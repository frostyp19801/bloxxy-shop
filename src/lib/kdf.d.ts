export function sha256Bytes(data: Uint8Array): Uint8Array;
export function sha256Hex(text: string): string;
export function pbkdf2Sha256Js(password: string, salt: Uint8Array, iterations: number): Uint8Array;
export function pbkdf2Sha256(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array>;
export function toBase64(bytes: Uint8Array): string;
export function fromBase64(text: string): Uint8Array;
export function randomBytes(length: number): Uint8Array;
export function safeEqual(a: Uint8Array, b: Uint8Array): boolean;
