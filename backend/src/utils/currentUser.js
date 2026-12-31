const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");

/**
 * Resolve a login token to the user as they are in the database right now.
 *
 * Tokens stay valid for 720 days, so the role inside one can be long out of
 * date. The token only proves who the user is; the role must come from here.
 *
 * Throws if the token is invalid or expired (err.invalidToken === true) or if
 * the database lookup fails. Returns null if the account no longer exists.
 */
async function getCurrentUser(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.id) throw new Error("Token has no user id");
  } catch (err) {
    err.invalidToken = true;
    throw err;
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: { id: true, name: true, role: true },
  });

  return user ? { ...decoded, ...user } : null;
}

const STAFF_ROLES = ["admin", "employ", "employee", "supleyer"];

const isStaff = (user) =>
  STAFF_ROLES.includes(String(user.role || "").toLowerCase());

module.exports = { getCurrentUser, isStaff };
