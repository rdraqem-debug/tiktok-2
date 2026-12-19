"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyVaultSecrets = applyVaultSecrets;
/**
 * Reads the application secrets from Vault before the config is built, so the
 * database password and the session secret are not in a plain .env on the box.
 * If Vault is unreachable the process keeps the environment it was started
 * with, which is what the CI and the local compose file rely on.
 */
const node_fs_1 = require("node:fs");
/** The root token is not in the environment: it lives in a root-only file on the host. */
function resolveToken() {
    if (process.env.VAULT_TOKEN)
        return process.env.VAULT_TOKEN;
    const file = process.env.VAULT_TOKEN_FILE;
    if (!file)
        return undefined;
    try {
        const parsed = JSON.parse((0, node_fs_1.readFileSync)(file, 'utf8'));
        return parsed.root_token;
    }
    catch {
        return undefined;
    }
}
async function applyVaultSecrets(attempts = 10, delayMs = 2000) {
    const addr = process.env.VAULT_ADDR;
    const token = resolveToken();
    if (!addr || !token)
        return { source: 'env', keys: [] };
    // Vault can still be sealed when the container starts, so the read is retried
    // before the process gives up and falls back to the environment.
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            const response = await fetch(`${addr.replace(/\/$/, '')}/v1/secret/data/raqeem`, {
                headers: { 'X-Vault-Token': token },
                signal: AbortSignal.timeout(4000),
            });
            if (response.ok) {
                const body = (await response.json());
                const secrets = body.data?.data ?? {};
                const applied = [];
                for (const [key, value] of Object.entries(secrets)) {
                    if (typeof value !== 'string' || value.length === 0)
                        continue;
                    if (process.env[key])
                        continue;
                    process.env[key] = value;
                    applied.push(key);
                }
                return { source: applied.length > 0 ? 'vault' : 'env', keys: applied };
            }
            if (response.status !== 503 && response.status !== 500)
                return { source: 'env', keys: [] };
        }
        catch {
            // sealed, unreachable, or still starting: wait and try again
        }
        if (attempt < attempts)
            await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return { source: 'env', keys: [] };
}
//# sourceMappingURL=bootstrap.js.map