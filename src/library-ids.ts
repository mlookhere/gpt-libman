export function isLibraryDirectoryId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,160}$/.test(value) &&
    !value.startsWith("gptlm_") &&
    !/^(?:libfile|file|page|site|artifact|space)[_-]/i.test(value) &&
    value !== "__root__";
}
