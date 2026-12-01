export function validScreenshot(value: unknown): value is string {
  if(typeof value!=='string'||value.length>768_000||!value.startsWith('/9j/'))return false;
  const bytes=Buffer.from(value,'base64');
  return bytes.at(-2)===0xff&&bytes.at(-1)===0xd9&&bytes.toString('base64')===value;
}
