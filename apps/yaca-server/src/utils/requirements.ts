const MIN_LEGACY_SERVER_BUILD = 27092

export const meetsServerRequirements = () => {
    // Only legacy FXServer reports "v1.0.0.<build>"; GTAV Enhanced (cfx-server) restarted its build numbering and always runs OneSync.
    const legacyBuild = GetConvar('version', '').match(/v1\.0\.0\.(\d+)/)
    if (!legacyBuild) return true

    const build = Number.parseInt(legacyBuild[1], 10)
    if (build < MIN_LEGACY_SERVER_BUILD) {
        console.error(`[YaCA] Server build ${build} is too old, at least ${MIN_LEGACY_SERVER_BUILD} is required.`)
        return false
    }

    if (GetConvar('onesync', 'off') === 'off') {
        console.error('[YaCA] OneSync is required, please enable it in your server config.')
        return false
    }

    return true
}
