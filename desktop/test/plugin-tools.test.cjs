"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { TOOL_DEFINITIONS, runTool } = require("../src/plugin-tools.cjs");
const run = (id, input, aux) => runTool("dragoncord." + id, input, aux);
const examples = {
  "calculator": ["(-2.5e2 + 192) / 2 % 7", "", "-1"],
  "unit-converter": ["32 °F", "°C", "32 °f = 0 °c"],
  "color-info": ["#f00", "", "#FF0000\nRGB 255, 0, 0\nHSL 0°, 100%, 50%"],
  "snowflake-info": ["175928847299117063", "", /2016-04-30T11:18:25\.796Z/],
  "word-count": ["  hola\n mundo\t🐉  ", "", "3 palabras"],
  "character-counter": ["A👨‍👩‍👧", "", /^2 caracteres visibles · 6 puntos Unicode · 19 bytes UTF-8$/],
  "char-info": ["A🐉", "", '"A" U+0041\n"🐉" U+1F409'],
  "reverse-text": ["A👨‍👩‍👧b", "", "b👨‍👩‍👧A"],
  "talk-in-reverse": ["Dragon", "", "nogarD"],
  "leet-text": ["Aest", "", "4357"],
  "space-out": ["A🐉b\ncd", "", "A 🐉 b\nc d"],
  "clap-text": ["A bien hecho", "", "A 👏 bien 👏 hecho"],
  "bold-text": ["Az9é", "", "𝐀𝐳𝟗é"],
  "starify": ["Hola", "", "｡ﾟ☆ Hola ☆ﾟ｡"],
  "write-upper-case": ["hola. ¿qué tal?\nbien", "", "Hola. ¿Qué tal?\nBien"],
  "unindent": ["    a\n      b\n", "", "a\n  b\n"],
  "zero-width-sanitizer": ["A\u200bB\u2063👨‍👩‍👧", "", "AB👨‍👩‍👧"],
  "clear-urls": ["https://example.com/p?utm_source=x&id=ab%20cd&gclid=y#part.", "", "https://example.com/p?id=ab%20cd#part."],
  "normalize-message-links": ["ok https://ptb.discordapp.com/channels/123/456/789", "", "ok https://discord.com/channels/123/456/789"],
  "send-timestamps": ["2027-01-02T18:30+01:00", "F", "<t:1798911000:F>"],
  "uuid-generator": ["", "", /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/],
  "text-replace": ["ab ab", '[["ab","$1"]]', "$1 $1"],
  "auto-vaporwave": ["A b1", "", "Ａ　ｂ１"],
  "signature": ["Hola", "Dragon", "Hola\nDragon"],
  "decode-base64": ["SG9sYQ==", "", "Hola"],
  "hash": ["abc", "", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
  "password-generator": ["26", "no", /^[A-HJ-NP-Za-km-z2-9]{26}$/],
  "countdown": ["2099-01-01T00:00Z", "", /días, \d+ h, \d+ min, \d+ s\n2099-01-01T00:00:00\.000Z$/],
  "google-that": ["paz y amor 🐉", "", "https://www.google.com/search?q=paz%20y%20amor%20%F0%9F%90%89"],
  "vibe-check": ["", "", /Neon|Atardecer|Brisa|Modo|Horizonte/],
  "lorem-ipsum": ["2", "", /Lorem ipsum[\s\S]+\n\nLorem ipsum/],
  "ship-calc": ["Dragon", "Cati", /^Dragon \+ Cati = \d+% \(solo por diversión\)$/],
  "emojify": ["ab9", "", "🇦 🇧 9️⃣"],
  "anonymise-file-names": ["contrato.PDF", "", /^archivo-[a-f0-9]{16}\.pdf$/],
  "secret-guard": ["token=example-not-real", "", /Posible información sensible: asignación que parece contener un secreto/],
  "suspicious-links": ["http://127.0.0.1/x", "", /HTTPS[\s\S]+IP literal/],
  "translate-plus": ["Dragon", "versalitas", "ᴅʀᴀɢᴏɴ"],
  "color-text": ["Hola", "azul;negrita;negro", "\x60\x60\x60ansi\n\x1b[1;34;40mHola\x1b[0m\n\x60\x60\x60"],
  "local-times": ["8pm EST", "2027-01-02", /UTC: 2027-01-03T01:00:00\.000Z$/],
  "tone-indicators": ["Me alegro /gen. No es broma /srs", "", "Me alegro /gen (genuino). No es broma /srs (en serio)"],
  "markdown-tables": ["| A | B |\n| --- | ---: |\n| x\\|y | 9 |", "", "┌─────┬─────┐\n│ A   │   B │\n├─────┼─────┤\n│ x|y │   9 │\n└─────┴─────┘"],
  "id-translater": ["175928847299117063", "rol", "<@&175928847299117063>"],
  "rock-paper-scissors": ["piedra", "", /^Tú: 🪨 piedra · DragonCord: .+\n(Empate|Ganas|Pierdes)$/u],
};

test("every advertised local tool is unique, uses Android namespace, and has behavior coverage", () => {
  assert.deepEqual(new Set(TOOL_DEFINITIONS.map(tool => tool.id)), new Set(Object.keys(examples).map(k => "dragoncord." + k)));
  assert.equal(TOOL_DEFINITIONS.length, Object.keys(examples).length);
  for (const tool of TOOL_DEFINITIONS) {
    assert(Object.isFrozen(tool));
    assert.equal(typeof tool.inputLabel, "string");
    assert.equal(typeof tool.description, "string");
    if (tool.supportsAux) assert.equal(typeof tool.auxLabel, "string");
  }
  assert(Object.isFrozen(TOOL_DEFINITIONS));
});
for (const [id, [input, aux, expected]] of Object.entries(examples)) {
  test("offline behavior: " + id, () => {
    const actual = run(id, input, aux);
    if (expected instanceof RegExp) assert.match(actual, expected);
    else assert.equal(actual, expected);
  });
}
test("calculator uses bounded parsing, preserves order and rejects code, bad syntax and non-finite arithmetic", () => {
  assert.equal(run("calculator", "2 + 3 * (4 - .5)"), "12.5");
  for (const expression of ["process.exit()", "2**4", "1/0", "1e999", "11e", "3 4", "(".repeat(35) + "0" + ")".repeat(35)]) assert.throws(() => run("calculator", expression));
});
test("URL transforms cannot change origins of lookalikes or sanitize signed links", () => {
  for (const href of ["https://canary.discord.com.evil.example/channels/12", "https://canary.discord.com@evil.example/channels/12"]) {
    assert.equal(run("normalize-message-links", href), href);
  }
  const signed = "https://cdn.example.com/file?X-Amz-Signature=synthetic&utm_source=x";
  assert.equal(run("clear-urls", signed), signed);
  assert.match(run("suspicious-links", "https://discord.com@evil.example/a"), /datos antes del dominio/);
});
test("rejects unknown IDs, structured types, maximum-size inputs and invalid parameters", () => {
  assert.throws(() => runTool("__proto__","text"));
  assert.throws(() => run("hash",{}));
  assert.throws(() => run("hash","x".repeat(8193)));
  assert.throws(() => run("text-replace","a".repeat(200), JSON.stringify([["a","b".repeat(200)]])));
  assert.throws(() => run("text-replace","x",'[["","a"]]'));
  assert.throws(() => run("unit-converter","2 kg","km"));
  assert.throws(() => run("color-info","calc(#fff)"));
  assert.throws(() => run("snowflake-info","18446744073709551616"));
  assert.throws(() => run("send-timestamps","2027-02-31T14:00Z","t"));
  assert.throws(() => run("send-timestamps","20:70", "t"));
  assert.throws(() => run("send-timestamps","2:00","x"));
  assert.throws(() => run("decode-base64","Sa==="));
  assert.throws(() => run("decode-base64","//8="));
  assert.throws(() => run("decode-base64","AB=="));
  assert.throws(() => run("password-generator","7","no"));
  assert.throws(() => run("anonymise-file-names","../file.pdf"));
  assert.throws(() => run("translate-plus","test","provider"));
  assert.throws(() => run("color-text","bad\x60\x60\x60","azul"));
  assert.throws(() => run("color-text","hello","untrusted value"));
  assert.equal((run("color-text","safe\x1b[35m","rojo").match(/\x1b/g) ?? []).length, 2);
  assert.throws(() => run("local-times","8pm CST","2027-01-02"));
  assert.throws(() => run("local-times","20:00 UTC+99:00","2027-01-02"));
  assert.throws(() => run("markdown-tables","x | y\nnot a separator"));
  assert.throws(() => run("id-translater","175928847299117063","everyone"));
  assert.throws(() => run("rock-paper-scissors","dragón"));
});
test("SecretGuard never repeats text and output of random tools is not fixed", () => {
  const marker = "this-is-synthetic-please-do-not-log";
  assert(!run("secret-guard", "contraseña=" + marker).includes(marker));
  assert.notEqual(run("uuid-generator"), run("uuid-generator"));
  assert.notEqual(run("password-generator"), run("password-generator"));
});
