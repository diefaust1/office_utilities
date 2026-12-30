import { it, expect } from "vitest";
import { formatSpeech } from "./formatting";
it("formats spoken commands with automatic punctuation", () => {
  expect(
    formatSpeech(
      "Hello, comma world. New paragraph. Ready, question mark.",
      "en",
      true,
    ),
  ).toBe("Hello, world.\n\nReady?");
  expect(
    formatSpeech(
      "Liste Doppelpunkt neue Zeile Äpfel, Komma Birnen Punkt.",
      "de",
      true,
    ),
  ).toBe("Liste:\nÄpfel, Birnen.");
  expect(formatSpeech("Bullet point One. Bullet point Two.", "en", true)).toBe(
    "- One.\n- Two.",
  );
});
it("preserves literal phrases when disabled and avoids substrings", () => {
  expect(formatSpeech("new line", "en", false)).toBe("new line");
  expect(formatSpeech("Der Treffpunkt ist Köln.", "de", true)).toBe(
    "Der Treffpunkt ist Köln.",
  );
});

it.each(["mixed", "auto"])("uses both command sets for %s", (language) => {
  expect(formatSpeech("Hello neue Zeile Danke full stop", language, true)).toBe(
    "Hello\nDanke.",
  );
  expect(
    formatSpeech("Hello neue Zeile Danke full stop", language, false),
  ).toBe("Hello neue Zeile Danke full stop");
});
