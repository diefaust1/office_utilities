const commands: Record<string, Record<string, string>> = {
  en: {
    "new paragraph": "\n\n",
    "new line": "\n",
    "bullet point": "\n- ",
    "question mark": "?",
    "exclamation mark": "!",
    "full stop": ".",
    comma: ",",
    colon: ":",
  },
  de: {
    "neuer absatz": "\n\n",
    "neue zeile": "\n",
    aufzählungspunkt: "\n- ",
    fragezeichen: "?",
    ausrufezeichen: "!",
    punkt: ".",
    komma: ",",
    doppelpunkt: ":",
  },
};

commands.mixed = { ...commands.en, ...commands.de };
commands.auto = commands.mixed;

export function commandList(language: string) {
  return Object.keys(commands[language]).join(" · ");
}

// Only transform the current recognition result, never the existing editor contents.
export function formatSpeech(raw: string, language: string, enabled: boolean) {
  if (!enabled) return raw;
  const words = commands[language];
  const pattern = new RegExp(
    "(?<![\\p{L}\\p{N}_])(" +
      Object.keys(words).join("|") +
      ")(?![\\p{L}\\p{N}_])[.,:!?]*",
    "giu",
  );
  let result = "";
  let start = 0;
  for (const match of raw.matchAll(pattern)) {
    result += raw.slice(start, match.index);
    const replacement = words[match[1].toLowerCase()];
    result = result.trimEnd();
    if (replacement.startsWith("\n")) {
      result = result.replace(/[,;]$/, "") + replacement;
    } else {
      result = result.replace(/[.,:!?]+$/, "") + replacement + " ";
    }
    start = match.index + match[0].length;
    while (start < raw.length && raw[start] === " ") start++;
  }
  return (result + raw.slice(start)).trim();
}
