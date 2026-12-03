// data-rieng/start.js — điểm vào cho bản backend tài khoản riêng:  node data-rieng/start.js
// Có ACCOUNT_REPO → tài khoản ở repo GitHub riêng; không có → chạy y như `node server.js` cũ.
'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), override: !process.env.VERCEL && process.env.NODE_ENV !== 'production' });
require('./hook').installIfEnabled();
module.exports = require('../server.js');
