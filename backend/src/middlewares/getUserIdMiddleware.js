const { getCurrentUser } = require('../utils/currentUser');

// Middleware to get userId or set null for guest
async function getUserIdMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    // No token → guest user
    req.userId = null;
    req.userRole = null;
    return next();
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    req.userId = null;
    req.userRole = null;
    return next();
  }

  try {
    const user = await getCurrentUser(token);
    req.userId = user?.id || null; // deleted account → guest
    req.userRole = user?.role || null;
  } catch (err) {
    if (!err.invalidToken) {
      console.error('❌ Failed to load user:', err);
      return res.status(500).json({ message: 'Server error' });
    }
    console.warn('⚠️ Invalid token, proceeding as guest');
    req.userId = null; // treat as guest
    req.userRole = null;
  }

  next();
}

module.exports = {getUserIdMiddleware};
