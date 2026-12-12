// Synthetic test modules. Do not load user skills to probe the runtime.
function uint(n:number):number[] {
  const parts=[];
  do { const chunk=n & 127; n=Math.floor(n/128); parts.push(chunk | (n?128:0)); } while(n);
  return parts;
}
function section(id:number, bytes:number[]) { return [id,...uint(bytes.length),...bytes]; }
function text(value:string) { const bytes=[...Buffer.from(value)]; return [...uint(bytes.length),...bytes]; }
export function makeTestWasm(instructions:number[], options:{memoryPages?:number;foreignImport?:string}={}) {
  const imports=[2,...text("nimoros"),...text("fuel"),0,0,...text(options.foreignImport??"nimoros"),...text("request"),0,1];
  const body=[0,...instructions,0x0b];
  return Buffer.from([
    0,0x61,0x73,0x6d,1,0,0,0,
    ...section(1,[3,0x60,0,0,0x60,1,0x7f,1,0x7f,0x60,0,1,0x7f]),
    ...section(2,imports),...section(3,[1,2]),
    ...(options.memoryPages===undefined?[]:section(5,[1,1,1,options.memoryPages])),
    ...section(7,[1,...text("run"),0,2]),...section(10,[1,...uint(body.length),...body]),
  ]);
}
