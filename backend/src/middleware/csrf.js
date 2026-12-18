const crypto = require("node:crypto");

const csrfCookie = "opspulse_csrf";
function csrf(req, res, next) {
  if (req.method === "GET" && req.path === "/api/auth/csrf") {
    const token = crypto.randomBytes(32).toString("hex");
    res.cookie(csrfCookie, token, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "strict",
      path: "/",
    });
    return res.json({ success: true, csrfToken: token });
  }
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const cookie = req.cookies?.[csrfCookie];
  const header = req.get("x-csrf-token");
  if (
    !cookie ||
    !header ||
    cookie.length !== header.length ||
    !crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(header))
  ) {
    return res
      .status(403)
      .json({
        success: false,
        message: "CSRF validation failed. Refresh the page and try again.",
      });
  }
  return next();
}

module.exports = csrf;
