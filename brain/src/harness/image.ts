export const MAX_SCREENSHOTS = 4;
export const SCREENSHOT_BYTES = 768_000; // Base64 characters for up to 576 KB of JPEG data.

export function validScreenshot(value: unknown): value is string {
  if(typeof value!=='string'||value.length>SCREENSHOT_BYTES||!value.startsWith('/9j/'))return false;
  const bytes=Buffer.from(value,'base64');
  return bytes.at(-2)===0xff&&bytes.at(-1)===0xd9&&bytes.toString('base64')===value;
}

export function validScreenshots(value: unknown): value is string[] {
  return Array.isArray(value) && value.length>0 && value.length<=MAX_SCREENSHOTS && Array.from(value).every(validScreenshot);
}
