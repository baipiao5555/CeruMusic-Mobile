declare module 'crypto-js' {
  const CryptoJS: {
    AES: {
      decrypt(value: string, key: string): { toString(encoder?: unknown): string }
    }
    enc: {
      Utf8: unknown
    }
  }
  export default CryptoJS
}
