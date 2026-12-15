export function zoteroPrefs(style: string, lang = "ru-RU") {
  const metadata: Record<string, string> = {};
  // Zotero reads the document preferences in numbered Word properties.
  const id =
    /<id>\s*(https?:\/\/www\.zotero\.org\/styles\/[\w.-]+)\s*<\/id>/i.exec(
      style,
    )?.[1];
  if (id) {
    const session = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    const prefs =
      '<data data-version="3" zotero-version="7.0"><session id="' +
      session +
      '"/><style id="' +
      id +
      '" locale="' +
      (lang === "en-US" ? "en-US" : "ru-RU") +
      '" hasBibliography="1" bibliographyStyleHasBeenSet="0"/><prefs><pref name="fieldType" value="Field"/><pref name="delayCitationUpdates" value="false"/></prefs></data>';
    for (let i = 0; i < prefs.length; i += 255)
      metadata["ZOTERO_PREF_" + (1 + i / 255)] = prefs.slice(i, i + 255);
  }
  return metadata;
}
