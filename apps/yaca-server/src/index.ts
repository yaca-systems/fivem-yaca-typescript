/// <reference types="@citizenfx/server" />

import { meetsServerRequirements } from './utils'
import { YaCAServerModule } from './yaca'

exports('isEnabled', () => GetConvarBool('yaca_enabled', true))

if (!GetConvarBool('yaca_enabled', true)) {
    console.log('YaCA is disabled. Exiting...')
} else if (meetsServerRequirements()) {
    new YaCAServerModule()
}
