/** SGFのバイト列を文字列に。CA[] の指定 → UTF-8 → GB18030 → Shift_JIS → EUC-KR の順に試す */
export function decodeSgfBytes(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  const ascii = new TextDecoder('latin1').decode(bytes.slice(0, 2000))
  const ca = ascii.match(/CA\[([^\]]+)\]/)?.[1]?.trim().toLowerCase()
  const tryDecode = (enc: string, fatal = true) => {
    try {
      return new TextDecoder(enc, { fatal }).decode(bytes)
    } catch {
      return null
    }
  }
  if (ca && ca !== 'utf-8' && ca !== 'utf8') {
    const s = tryDecode(ca)
    if (s != null) return s
  }
  return tryDecode('utf-8') ?? tryDecode('gb18030') ?? tryDecode('shift_jis') ?? tryDecode('euc-kr') ?? new TextDecoder('utf-8').decode(bytes)
}
