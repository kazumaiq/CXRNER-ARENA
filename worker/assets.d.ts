declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
declare module "*?inline" {
  const uri: string;
  export default uri;
}
