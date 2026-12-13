// Makes and checks the IDs of UIs.

const ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_\-.]{0,63}$/;

// The random part keeps two add-ons that make a UI in the same millisecond apart.
const RANDOM_ID_CHARS = 8;
const ID_RADIX = 36;
let idCount = 0;

function randomIdPart(): string {
  return Array.from({ length: RANDOM_ID_CHARS }, () =>
    Math.floor(Math.random() * ID_RADIX).toString(ID_RADIX),
  ).join("");
}

export function newUIId(): string {
  const time = Date.now().toString(ID_RADIX);
  const count = (idCount++).toString(ID_RADIX);
  return `_${time}${count}${randomIdPart()}`;
}

export function assertUIId(id: string): void {
  if (!ID_PATTERN.test(id)) {
    throw new Error(
      `Invalid ID "${id}": IDs start with a letter, digit or _ and use up to 64 letters, digits, _, - and .`,
    );
  }
}
