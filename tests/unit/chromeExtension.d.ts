// The content scripts are classic scripts that publish APIs on globalThis.
declare module "*/chrome-extension/content/core.js";
declare module "*/chrome-extension/content/bionic.js";
declare module "*/chrome-extension/content/quickread.js";
declare module "*/chrome-extension/content/markdown-view.js";
declare module "*/chrome-extension/content/reader.js";
// The iPhone reader's plain-JS modules, imported by mobileReader.test.ts.
declare module "*/mobile-reader/app/sources.js";
declare module "*/mobile-reader/app/position.js";
declare module "*/mobile-reader/app/book-search.js";
declare module "*/mobile-reader/app/dictionary.js";
declare module "*/mobile-reader/worker/index.js";
