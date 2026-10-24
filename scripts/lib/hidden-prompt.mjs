// Reads a secret from the terminal without echoing it. Handles typed and pasted input one character at a
// time (a paste or fast typing can arrive as one chunk), drops bracketed-paste markers and other escape
// sequences that some terminals wrap pasted text in, and ignores non-printable characters.

import { stdin, stdout } from "node:process";

export function askHidden(question) {
  if (!stdin.isTTY) throw new Error("A hidden prompt needs an interactive terminal.");
  return new Promise((resolve) => {
    stdout.write(question);
    let value = "";
    let escape = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      stdout.write("\n");
      resolve(value);
    };

    const onData = (chunk) => {
      for (const char of chunk) {
        if (escape) {
          // Skip an escape sequence such as ESC[200~ / ESC[201~ (bracketed paste) or arrow keys.
          escape += char;
          if (escape.length > 1 && /[A-Za-z~]/.test(char)) escape = "";
          continue;
        }
        if (char === "\u001b") escape = char;
        else if (char === "\r" || char === "\n") return finish();
        else if (char === "\u0003") {
          stdout.write("\n");
          process.exit(130);
        } else if (char === "\u0008" || char === "\u007f") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    stdin.on("data", onData);
  });
}
