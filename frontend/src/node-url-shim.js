// Browser shim: @fhevm/sdk only touches node:url in a real Node CJS process.
export default {};
export const pathToFileURL = p => new URL("file://" + p);
