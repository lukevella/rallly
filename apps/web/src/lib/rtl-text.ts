// The Unicode blocks reserved for right-to-left scripts: Hebrew, Arabic,
// Syriac, Thaana, N'Ko and others, their presentation forms, and the
// supplementary blocks.
const rtlPattern =
  /[\u{0590}-\u{08FF}\u{FB1D}-\u{FDFF}\u{FE70}-\u{FEFC}\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Whether any character of the text belongs to a right-to-left script. */
export function hasRtlText(text: string) {
  return rtlPattern.test(text);
}
