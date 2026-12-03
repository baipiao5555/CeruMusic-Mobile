import { preparePluginSource, type ImportFormat } from './formats'

/**
 * Backwards-compatible entry point. Format-specific work lives in
 * `formats.ts`; keeping this alias avoids a second parser in older callers.
 */
export async function normalizeKnownPluginCode(
  input: string,
  sourceName?: string,
  format: ImportFormat = 'auto',
  version?: string
): Promise<string> {
  return preparePluginSource(input, { sourceName, format, version })
}
