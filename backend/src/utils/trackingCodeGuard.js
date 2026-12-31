const net = require("node:net");
const prisma = require("../config/prisma");
const { getCurrentUser, isStaff } = require("./currentUser");

// A tracking code opens an order for guests, and there are only 900,000 codes.
// So each network may try a few wrong ones per hour, on all routes and the live
// updates together. Hundreds of students share the campus network, so a phone
// can still open the orders it made or opened before when others used up the
// tries. Only that phone: for the whole network, guessing would have no limit.
const MAX_WRONG_CODES = 50;
const HOUR = 60 * 60 * 1000;
const MAX_WAITING = 200; // checks at the same moment, for one network
const MAX_KEPT = 5000; // networks and phones kept in memory

const networks = new Map();
const phones = new Map(); // the codes each phone opened, by its random name

/** Keeps the most recently used entries: the first is the one used longest ago. */
function keep(entries, key, value) {
  entries.delete(key);
  entries.set(key, value);
  if (entries.size > MAX_KEPT) entries.delete(entries.keys().next().value);
}

const isTrackingCode = (code) =>
  typeof code === "string" && /^FD-\d{6}$/.test(code);

function getAddress({ headers, socket }) {
  // Visitors reach the server through Cloudflare, which puts their address
  // here. X-Forwarded-For is no use: visitors can write in it themselves.
  const visitor = headers["cf-connecting-ip"];
  if (net.isIPv4(visitor)) return visitor;
  // One visitor can have very many IPv6 addresses with the same beginning.
  if (net.isIPv6(visitor)) return visitor.split(":").slice(0, 3).join(":");
  return socket.remoteAddress;
}

function getNetwork(request) {
  const address = getAddress(request);
  const network = networks.get(address) || {
    wrong: new Set(),
    since: Date.now(),
    waiting: 0,
    lastCheck: Promise.resolve(),
  };
  if (Date.now() - network.since > HOUR) {
    network.wrong.clear();
    network.since = Date.now();
  }
  keep(networks, address, network);
  return network;
}

/** The website gives each phone a long random name, which nobody can guess. */
const getPhone = (request) => request.headers["x-device-id"];

function rememberCode(phone, code) {
  if (typeof phone !== "string" || !/^[\w-]{20,64}$/.test(phone)) return;
  keep(phones, phone, (phones.get(phone) || new Set()).add(code));
}

/** Returns which codes exist, or null after too many wrong ones. */
async function lookUp(network, codes) {
  if (network.wrong.size >= MAX_WRONG_CODES) return null;

  const orders = await prisma.order.findMany({
    where: { trackingCode: { in: codes } },
    select: { trackingCode: true },
  });
  const real = orders.map(({ trackingCode }) => trackingCode);
  for (const code of codes) {
    if (!real.includes(code)) network.wrong.add(code);
  }
  if (network.wrong.size >= MAX_WRONG_CODES) {
    console.warn("⚠️ Too many wrong tracking codes from one network");
  }
  return real;
}

/** One after the other, so that many tries at once are all counted. */
async function lookUpInTurn(network, codes) {
  if (network.waiting >= MAX_WAITING) return null;
  network.waiting++;
  const check = network.lastCheck.then(() => lookUp(network, codes));
  network.lastCheck = check.catch(() => {});
  try {
    return await check;
  } finally {
    network.waiting--;
  }
}

/**
 * Checks tracking codes that a visitor sent. Returns the ones that exist, and
 * whether codes were refused because this network tried too many wrong ones.
 */
async function checkCodes(request, codes, phone = getPhone(request)) {
  const opened = codes.filter((code) => phones.get(phone)?.has(code));
  const unknown = codes.filter(
    (code) => isTrackingCode(code) && !opened.includes(code),
  );
  if (unknown.length === 0) return { known: opened, refused: false };

  const real = await lookUpInTurn(getNetwork(request), unknown);
  real?.forEach((code) => rememberCode(phone, code));
  return { known: [...opened, ...(real || [])], refused: real === null };
}

/** Staff and the account that made the order need no guesses. */
async function isSignedInFor(req, code) {
  const token = (req.headers.authorization || "").split(" ")[1];
  if (!token) return false;
  try {
    const user = await getCurrentUser(token);
    if (!user) return false;
    if (isStaff(user)) return true;
    return Boolean(
      await prisma.order.findFirst({
        where: { trackingCode: code, userId: user.id },
        select: { id: true },
      }),
    );
  } catch (err) {
    if (err.invalidToken) return false;
    throw err;
  }
}

/** For every route with a tracking code in its address. */
async function guardTrackingCode(req, res, next) {
  const { code } = req.params;
  try {
    const { refused } = await checkCodes(req, [code]);
    if (refused && !(await isSignedInFor(req, code))) {
      return res.status(429).json({
        message:
          "Too many wrong codes were tried on this Wi-Fi. Use mobile data, or try again in an hour.",
        code: "TOO_MANY_WRONG_CODES",
      });
    }
  } catch (err) {
    console.error("❌ Could not check a tracking code:", err);
    return res.status(500).json({ message: "Server error" });
  }
  return next();
}

module.exports = { checkCodes, getPhone, rememberCode, guardTrackingCode };
