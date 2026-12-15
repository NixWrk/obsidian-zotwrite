// Keep Node.js, SQLite and PDF readers out of the mobile initialization path.
const { Platform } = require("obsidian");
module.exports =
  Platform.isDesktop && Platform.isDesktopApp
    ? require("./main")
    : require("./portable");
