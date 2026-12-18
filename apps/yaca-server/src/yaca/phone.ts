import { PHONE_SPEAKER_STATE_NAME } from '@yaca-voice/common'
import { YacaFilterEnum } from '@yaca-voice/types'
import { triggerClientEvent } from '../utils/events'
import type { YaCAPlayer, YaCAServerModule } from './main'

const RANGE_TOLERANCE = 5

/**
 * The phone module for the server.
 */
export class YaCAServerPhoneModle {
    private serverModule: YaCAServerModule

    /**
     * Creates an instance of the phone module.
     *
     * @param {YaCAServerModule} serverModule - The server module.
     */
    constructor(serverModule: YaCAServerModule) {
        this.serverModule = serverModule

        this.registerEvents()
        this.registerExports()
    }

    /**
     * Register server events.
     */
    registerEvents() {
        /**
         * Handles the "server:yaca:phoneSpeakerEmitWhisper" event.
         *
         * @param {number[]} enableForTargets - The IDs of the players to enable the phone speaker for.
         * @param {number[]} disableForTargets - The IDs of the players to disable the phone speaker for.
         */
        onNet('server:yaca:phoneSpeakerEmitWhisper', (enableForTargets?: number[], disableForTargets?: number[]) => {
            const player = this.serverModule.players.get(source)
            if (!player) {
                return
            }

            const speakerTargets = Player(source).state[PHONE_SPEAKER_STATE_NAME]
                ? (enableForTargets ?? []).filter((targetID) => this.isInRange(source, targetID, this.serverModule.sharedConfig.maxPhoneSpeakerRange))
                : []

            const listeners = player.voiceSettings.phoneSpeakerListeners
            for (const targetID of speakerTargets) {
                listeners.add(targetID)
            }
            for (const targetID of disableForTargets ?? []) {
                listeners.delete(targetID)
            }

            if (this.serverModule.serverConfig.useWhisper) {
                for (const callTarget of player.voiceSettings.inCallWith) {
                    const target = this.serverModule.players.get(callTarget)
                    if (!target) {
                        continue
                    }

                    const enableFor = speakerTargets.filter((targetID) => targetID !== callTarget)
                    const disableFor = disableForTargets?.filter((targetID) => targetID !== callTarget)

                    if (enableFor.length) {
                        emitNet('client:yaca:playersToPhoneSpeakerEmitWhisper', callTarget, enableFor, true)
                    }

                    if (disableFor?.length) {
                        emitNet('client:yaca:playersToPhoneSpeakerEmitWhisper', callTarget, disableFor, false)
                    }
                }
            }

            this.syncPhoneSpeakerRelays(source)
        })

        /**
         * Handles the "server:yaca:phoneEmit" event.
         *
         * @param {number[]} enableForTargets - The IDs of the players to enable the phone speaker for.
         * @param {number[]} disableForTargets - The IDs of the players to disable the phone speaker for.
         */
        onNet('server:yaca:phoneEmit', (enableForTargets?: number[], disableForTargets?: number[]) => {
            if (!this.serverModule.sharedConfig.phoneHearPlayersNearby) return

            const player = this.serverModule.players.get(source)
            if (!player) {
                return
            }

            const canEmit = this.serverModule.sharedConfig.phoneHearPlayersNearby !== 'PHONE_SPEAKER' || Player(source).state[PHONE_SPEAKER_STATE_NAME]
            const nearbyTargets = canEmit
                ? (enableForTargets ?? []).filter(
                      (targetID) => player.voiceSettings.ghosting || this.isInRange(source, targetID, this.serverModule.getPlayerVoiceRange(targetID)),
                  )
                : []

            if (nearbyTargets.length) {
                const relayedCallTargets: number[] = []

                for (const callTarget of player.voiceSettings.inCallWith) {
                    const callTargetPlayer = this.serverModule.players.get(callTarget)
                    if (!callTargetPlayer) continue

                    const relayTargets: number[] = []
                    const relayClientIds: number[] = []

                    for (const targetID of nearbyTargets) {
                        if (targetID === callTarget || callTargetPlayer.voiceSettings.inCallWith.has(targetID)) continue

                        const target = this.serverModule.players.get(targetID)
                        if (!target?.voicePlugin) continue

                        relayTargets.push(targetID)
                        relayClientIds.push(target.voicePlugin.clientId)
                    }

                    if (!relayClientIds.length) continue

                    for (const targetID of relayTargets) {
                        const map = player.voiceSettings.emittedPhoneSpeaker
                        const set = map.get(targetID) ?? new Set<number>()
                        set.add(callTarget)
                        map.set(targetID, set)
                    }

                    emitNet('client:yaca:phoneHearAround', callTarget, relayClientIds, true)

                    if (this.serverModule.serverConfig.useWhisper && callTargetPlayer.voicePlugin) {
                        triggerClientEvent('client:yaca:phoneHearAroundWhisper', relayTargets, [callTargetPlayer.voicePlugin.clientId], true)
                    }

                    relayedCallTargets.push(callTarget)
                }

                for (const callTarget of relayedCallTargets) {
                    this.syncPhoneSpeakerRelays(callTarget)
                }
            }

            if (disableForTargets?.length) {
                this.dropPhoneHearAround(source, disableForTargets)
            }
        })
    }

    registerExports() {
        /**
         * Creates a phone call between two players.
         *
         * @param {number} src - The player who is making the call.
         * @param {number} target - The player who is being called.
         * @param {boolean} state - The state of the call.
         */
        exports('callPlayer', (src: number, target: number, state: boolean) => this.callPlayer(src, target, state))

        /**
         * Creates a phone call between two players with the old effect.
         *
         * @param {number} src - The player who is making the call.
         * @param {number} target - The player who is being called.
         * @param {boolean} state - The state of the call.
         */
        exports('callPlayerOldEffect', (src: number, target: number, state: boolean) => this.callPlayer(src, target, state, YacaFilterEnum.PHONE_HISTORICAL))

        /**
         * Mute a player during a phone call.
         *
         * @param {number} src - The source-id of the player to mute.
         * @param {boolean} state - The mute state.
         */
        exports('muteOnPhone', (src: number, state: boolean) => this.muteOnPhone(src, state))

        /**
         * Enable or disable the phone speaker for a player.
         *
         * @param {number} src - The source-id of the player to enable the phone speaker for.
         * @param {boolean} state - The state of the phone speaker.
         */
        exports('enablePhoneSpeaker', (src: number, state: boolean) => this.enablePhoneSpeaker(src, state))

        /**
         * Is player in a phone call.
         *
         * @param {number} src - The source-id of the player to check.
         */
        exports('isPlayerInCall', (src: number): [boolean, number[]] => {
            const player = this.serverModule.players.get(src)
            if (!player) {
                return [false, []]
            }

            return [player.voiceSettings.inCallWith.size > 0, [...player.voiceSettings.inCallWith]]
        })
    }

    /**
     * Whether the target is within the given range of the source player, including the serverside position tolerance.
     *
     * @param {number} src - The source player.
     * @param {number} targetID - The target player.
     * @param {number} range - The allowed range in meters.
     * @returns {boolean} False if the target is not a known YaCA player.
     */
    private isInRange(src: number, targetID: number, range: number): boolean {
        if (!this.serverModule.players.has(targetID)) return false

        const [x1, y1, z1] = GetEntityCoords(GetPlayerPed(src.toString()))
        const [x2, y2, z2] = GetEntityCoords(GetPlayerPed(targetID.toString()))

        return Math.hypot(x1 - x2, y1 - y2, z1 - z2) <= range + RANGE_TOLERANCE
    }

    /**
     * Whether any player still relays the given bystander into the call of the given member.
     *
     * @param {number} bystanderId - The player being relayed.
     * @param {number} callTarget - The call member he is relayed to.
     */
    private isPhoneHearAroundHeld(bystanderId: number, callTarget: number): boolean {
        for (const player of this.serverModule.players.values()) {
            if (player.voiceSettings.emittedPhoneSpeaker.get(bystanderId)?.has(callTarget)) return true
        }

        return false
    }

    private isPhoneSpeakerRelayHeld(bystanderId: number, listenerId: number, exceptHolderId: number): boolean {
        for (const [holderId, holder] of this.serverModule.players) {
            if (holderId !== exceptHolderId && holder.voiceSettings.phoneSpeakerRelays.get(bystanderId)?.has(listenerId)) return true
        }

        return false
    }

    private syncPhoneSpeakerRelays(holderId: number) {
        const holder = this.serverModule.players.get(holderId)
        if (!holder) return

        const { inCallWith, phoneSpeakerListeners, phoneSpeakerRelays } = holder.voiceSettings
        const wantedRelays = new Map<number, Set<number>>()

        if (holder.voicePlugin) {
            for (const emitter of this.serverModule.players.values()) {
                for (const [bystanderId, members] of emitter.voiceSettings.emittedPhoneSpeaker) {
                    if (!members.has(holderId) || wantedRelays.has(bystanderId)) continue

                    const listeners = [...phoneSpeakerListeners].filter((listenerId) => listenerId !== bystanderId && !inCallWith.has(listenerId))
                    if (listeners.length) wantedRelays.set(bystanderId, new Set(listeners))
                }
            }
        }

        const enabledLinks: [number, number][] = []
        const disabledLinks: [number, number][] = []

        for (const [bystanderId, listeners] of wantedRelays) {
            for (const listenerId of listeners) {
                if (!phoneSpeakerRelays.get(bystanderId)?.has(listenerId)) enabledLinks.push([bystanderId, listenerId])
            }
        }

        for (const [bystanderId, listeners] of phoneSpeakerRelays) {
            for (const listenerId of listeners) {
                if (!wantedRelays.get(bystanderId)?.has(listenerId)) disabledLinks.push([bystanderId, listenerId])
            }
        }

        holder.voiceSettings.phoneSpeakerRelays = wantedRelays

        this.emitPhoneSpeakerRelays(holder, enabledLinks, true)
        this.emitPhoneSpeakerRelays(
            holder,
            disabledLinks.filter(([bystanderId, listenerId]) => !this.isPhoneSpeakerRelayHeld(bystanderId, listenerId, holderId)),
            false,
        )
    }

    private emitPhoneSpeakerRelays(holder: YaCAPlayer, links: [number, number][], state: boolean) {
        const holderClientId = holder.voicePlugin?.clientId
        if (!links.length || (state && !holderClientId)) return

        const bystandersByListener = new Map<number, number[]>()
        const listenersByBystander = new Map<number, number[]>()

        for (const [bystanderId, listenerId] of links) {
            const bystanderClientId = this.serverModule.players.get(bystanderId)?.voicePlugin?.clientId
            const listenerClientId = this.serverModule.players.get(listenerId)?.voicePlugin?.clientId
            if (!bystanderClientId || !listenerClientId) continue

            bystandersByListener.set(listenerId, [...(bystandersByListener.get(listenerId) ?? []), bystanderClientId])

            if (state || !this.isPhoneHearAroundHeld(bystanderId, listenerId)) {
                listenersByBystander.set(bystanderId, [...(listenersByBystander.get(bystanderId) ?? []), listenerClientId])
            }
        }

        for (const [listenerId, bystanderClientIds] of bystandersByListener) {
            emitNet('client:yaca:phoneSpeakerRelay', listenerId, bystanderClientIds, holderClientId, state)
        }

        if (!this.serverModule.serverConfig.useWhisper) return

        // the bystander's whisper side reuses his hear around PHONE sender, the listener renders him as PHONE_SPEAKER
        for (const [bystanderId, listenerClientIds] of listenersByBystander) {
            emitNet('client:yaca:phoneHearAroundWhisper', bystanderId, listenerClientIds, state)
        }
    }

    /**
     * Drops the phone hear around relays of one emitter and tells both ends about it.
     *
     * Several emitters can hold the same (bystander, call member) pair - in a conference everybody in the call who
     * stands next to the bystander relays him to everybody else. On both ends that is one device, so the "off" is
     * only sent once the last emitter has given the pair up.
     *
     * @param {number} emitterId - The player whose relays are dropped.
     * @param {number[]} [bystanderIds] - Restrict to these bystanders, all of them when omitted.
     * @param {number[]} [callTargets] - Restrict to these call members, all of them when omitted.
     */
    dropPhoneHearAround(emitterId: number, bystanderIds?: number[], callTargets?: number[]) {
        const emitter = this.serverModule.players.get(emitterId)
        if (!emitter) return

        const emitted = emitter.voiceSettings.emittedPhoneSpeaker
        const droppedForMember = new Map<number, number[]>()

        for (const bystanderId of bystanderIds ?? [...emitted.keys()]) {
            const members = emitted.get(bystanderId)
            if (!members) continue

            for (const member of callTargets ?? [...members]) {
                if (!members.delete(member)) continue

                const bystanders = droppedForMember.get(member) ?? []
                bystanders.push(bystanderId)
                droppedForMember.set(member, bystanders)
            }

            if (!members.size) emitted.delete(bystanderId)
        }

        // after the bookkeeping above, so this emitter is not counted as still holding what he just gave up
        for (const [member, bystanders] of droppedForMember) {
            const memberPlayer = this.serverModule.players.get(member)
            if (!memberPlayer?.voicePlugin) continue

            const disableForTargets: number[] = []
            const disableClientIds: number[] = []

            for (const bystanderId of bystanders) {
                if (this.isPhoneHearAroundHeld(bystanderId, member)) continue

                const bystander = this.serverModule.players.get(bystanderId)
                if (!bystander?.voicePlugin) continue

                disableForTargets.push(bystanderId)
                disableClientIds.push(bystander.voicePlugin.clientId)
            }

            if (!disableClientIds.length) continue

            emitNet('client:yaca:phoneHearAround', member, disableClientIds, false)

            if (this.serverModule.serverConfig.useWhisper) {
                triggerClientEvent('client:yaca:phoneHearAroundWhisper', disableForTargets, [memberPlayer.voicePlugin.clientId], false)
            }
        }

        for (const member of droppedForMember.keys()) {
            this.syncPhoneSpeakerRelays(member)
        }
    }

    /**
     * Resends the phone hear around relays of a player who just (re)connected to the voice plugin.
     *
     * The emitting client only ever sends the changes of its bystanders, so a player who lost his devices on a
     * plugin restart would stay deaf to them until the bystanders around the call happen to change.
     *
     * @param {number} src - The player who (re)connected.
     */
    reestablishPhoneHearAround(src: number) {
        if (!this.serverModule.sharedConfig.phoneHearPlayersNearby) return

        const player = this.serverModule.players.get(src)
        if (!player?.voicePlugin) return

        const bystanderClientIds = new Set<number>()
        const memberClientIds = new Set<number>()

        for (const emitter of this.serverModule.players.values()) {
            for (const [bystanderId, members] of emitter.voiceSettings.emittedPhoneSpeaker) {
                // the player hears the bystanders standing next to his call members
                if (members.has(src)) {
                    const bystander = this.serverModule.players.get(bystanderId)
                    if (bystander?.voicePlugin) bystanderClientIds.add(bystander.voicePlugin.clientId)
                    continue
                }

                // the player is the bystander himself and whispers into the calls he is relayed to
                if (bystanderId === src && this.serverModule.serverConfig.useWhisper) {
                    for (const member of members) {
                        const memberPlayer = this.serverModule.players.get(member)
                        if (memberPlayer?.voicePlugin) memberClientIds.add(memberPlayer.voicePlugin.clientId)
                    }
                }
            }
        }

        const relayedBystandersByHolder = new Map<number, number[]>()

        for (const holder of this.serverModule.players.values()) {
            const holderClientId = holder.voicePlugin?.clientId
            if (!holderClientId) continue

            for (const [bystanderId, listeners] of holder.voiceSettings.phoneSpeakerRelays) {
                if (listeners.has(src)) {
                    const bystanderClientId = this.serverModule.players.get(bystanderId)?.voicePlugin?.clientId
                    if (bystanderClientId) {
                        relayedBystandersByHolder.set(holderClientId, [...(relayedBystandersByHolder.get(holderClientId) ?? []), bystanderClientId])
                    }
                }

                if (bystanderId === src && this.serverModule.serverConfig.useWhisper) {
                    for (const listenerId of listeners) {
                        const listenerClientId = this.serverModule.players.get(listenerId)?.voicePlugin?.clientId
                        if (listenerClientId) memberClientIds.add(listenerClientId)
                    }
                }
            }
        }

        if (bystanderClientIds.size) {
            emitNet('client:yaca:phoneHearAround', src, [...bystanderClientIds], true)
        }

        for (const [holderClientId, relayedClientIds] of relayedBystandersByHolder) {
            emitNet('client:yaca:phoneSpeakerRelay', src, relayedClientIds, holderClientId, true)
        }

        if (memberClientIds.size) {
            emitNet('client:yaca:phoneHearAroundWhisper', src, [...memberClientIds], true)
        }
    }

    /**
     * Drops every phone hear around relay the given player takes part in, in any of the three roles.
     *
     * @param {number} playerId - The player leaving.
     */
    dropAllPhoneHearAround(playerId: number) {
        for (const emitterId of this.serverModule.players.keys()) {
            if (emitterId === playerId) {
                this.dropPhoneHearAround(emitterId)
                continue
            }

            this.dropPhoneHearAround(emitterId, [playerId])
            this.dropPhoneHearAround(emitterId, undefined, [playerId])
        }

        this.serverModule.players.get(playerId)?.voiceSettings.phoneSpeakerListeners.clear()

        for (const [holderId, holder] of this.serverModule.players) {
            if (holderId === playerId || holder.voiceSettings.phoneSpeakerListeners.delete(playerId)) {
                this.syncPhoneSpeakerRelays(holderId)
            }
        }
    }

    /**
     * Call another player.
     *
     * @param {number} src - The player who is making the call.
     * @param {number} target - The player who is being called.
     * @param {boolean} state - The state of the call.
     * @param {YacaFilterEnum} filter - The filter to use for the call. Defaults to PHONE if not provided.
     */
    callPlayer(src: number, target: number, state: boolean, filter: YacaFilterEnum = YacaFilterEnum.PHONE) {
        const player = this.serverModule.getPlayer(src)
        const targetPlayer = this.serverModule.getPlayer(target)
        if (!player || !targetPlayer) {
            return
        }

        emitNet('client:yaca:phone', target, src, state, filter)
        emitNet('client:yaca:phone', src, target, state, filter)

        const playerState = Player(src).state
        const targetState = Player(target).state

        if (state) {
            player.voiceSettings.inCallWith.add(target)
            targetPlayer.voiceSettings.inCallWith.add(src)

            if (playerState[PHONE_SPEAKER_STATE_NAME]) {
                this.enablePhoneSpeaker(src, true)
            }

            if (targetState[PHONE_SPEAKER_STATE_NAME]) {
                this.enablePhoneSpeaker(target, true)
            }
        } else {
            this.muteOnPhone(src, false, true)
            this.muteOnPhone(target, false, true)

            player.voiceSettings.inCallWith.delete(target)
            targetPlayer.voiceSettings.inCallWith.delete(src)

            this.dropPhoneHearAround(src, undefined, [target])
            this.dropPhoneHearAround(target, undefined, [src])

            if (playerState[PHONE_SPEAKER_STATE_NAME]) {
                this.enablePhoneSpeaker(src, false)
            }

            if (targetState[PHONE_SPEAKER_STATE_NAME]) {
                this.enablePhoneSpeaker(target, false)
            }
        }

        emit('yaca:external:phoneCall', src, target, state, filter)
    }

    /**
     * Mute a player during a phone call.
     *
     * @param {number} src - The source-id of the player to mute.
     * @param {boolean} state - The mute state.
     * @param {boolean} [onCallStop=false] - Whether the call has stopped. Defaults to false if not provided.
     */
    muteOnPhone(src: number, state: boolean, onCallStop = false) {
        const player = this.serverModule.getPlayer(src)
        if (!player) {
            return
        }

        player.voiceSettings.mutedOnPhone = state
        emitNet('client:yaca:phoneMute', -1, src, state, onCallStop)
        emit('yaca:external:phoneMute', src, state)
    }

    /**
     * Enable or disable the phone speaker for a player.
     *
     * @param {number} src - The source-id of the player to enable the phone speaker for.
     * @param {boolean} state - The state of the phone speaker.
     */
    enablePhoneSpeaker(src: number, state: boolean) {
        const player = this.serverModule.getPlayer(src)
        if (!player) {
            return
        }

        const playerState = Player(src).state

        if (state && player.voiceSettings.inCallWith.size) {
            playerState.set(PHONE_SPEAKER_STATE_NAME, Array.from(player.voiceSettings.inCallWith), true)
            emit('yaca:external:phoneSpeaker', src, true)
        } else {
            playerState.set(PHONE_SPEAKER_STATE_NAME, null, true)
            emit('yaca:external:phoneSpeaker', src, false)
        }
    }
}
