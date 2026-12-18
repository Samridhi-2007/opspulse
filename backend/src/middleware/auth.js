const jwt = require("jsonwebtoken");
const User = require("../models/User");

const cookieName = "opspulse_session";
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "strict",
  path: "/",
});
async function requireAuth(req, res, next) {
  const token = req.cookies?.[cookieName];
  if (!token)
    return res
      .status(401)
      .json({ success: false, message: "Authentication required." });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "opspulse",
    });
    const user = await User.findById(payload.sub).select("+tokenVersion");
    if (!user || user.tokenVersion !== payload.ver)
      return res
        .status(401)
        .json({ success: false, message: "Session is no longer valid." });
    req.user = user;
    return next();
  } catch {
    return res
      .status(401)
      .json({ success: false, message: "Session is invalid or expired." });
  }
}

function requireRole(...roles) {
  return (req, res, next) =>
    roles.includes(req.user?.role)
      ? next()
      : res
          .status(403)
          .json({
            success: false,
            message: "Your role cannot perform this action.",
          });
}

function issueSession(res, user) {
  const token = jwt.sign(
    { sub: user.id, ver: user.tokenVersion },
    process.env.JWT_SECRET,
    {
      algorithm: "HS256",
      expiresIn: "15m",
      issuer: "opspulse",
    },
  );
  res.cookie(cookieName, token, { ...cookieOptions(), maxAge: 15 * 60 * 1000 });
}

function clearSession(res) {
  res.clearCookie(cookieName, cookieOptions());
}

module.exports = { requireAuth, requireRole, issueSession, clearSession };
