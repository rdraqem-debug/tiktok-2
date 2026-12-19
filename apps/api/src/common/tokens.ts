/** Injection tokens, kept in one file so the API and the worker wire the same objects. */
export const DB = Symbol('DB');
export const APP_CONFIG = Symbol('APP_CONFIG');
export const LOGGER = Symbol('LOGGER');
export const PERMISSIONS = Symbol('PERMISSIONS');
export const TIKTOK_CLIENT = Symbol('TIKTOK_CLIENT');
export const TOKEN_VAULT = Symbol('TOKEN_VAULT');
export const AUDIT = Symbol('AUDIT');
