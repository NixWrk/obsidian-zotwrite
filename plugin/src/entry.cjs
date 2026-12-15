// Keep Node.js, SQLite and PDF readers out of the mobile initialization path.
const { Platform } = require("obsidian");
module.exports =
  Platform.isMobileApp || Platform.isMobile
    ? require("./portable")
    : require("./main");
