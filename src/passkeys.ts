import {
    browserSupportsWebAuthn,
    browserSupportsWebAuthnAutofill,
    startAuthentication,
    startRegistration,
    WebAuthnAbortService,
} from "@simplewebauthn/browser";
import { NotSupportedError, toPasskeyError } from "./errors";
import { configure as configureHttp, get, post } from "./http";
import { resolveRemember } from "./remember";
import { defaultRoutes } from "./routes";
import type {
    PasskeysConfig,
    RegisterOptions,
    RegistrationOptionsResponse,
    RegistrationRequest,
    RegistrationResponse,
    RouteOverrides,
    VerifyOptions,
    VerifyOptionsResponse,
    VerifyRequest,
    VerifyResponse,
} from "./types";

let pendingAutofill: AbortController | null = null;

/**
 * Passkeys client for Laravel applications.
 */
export const Passkeys = {
    /**
     * Configure the passkeys client.
     */
    configure(config: PasskeysConfig): void {
        configureHttp(config);
    },

    /**
     * Check if the browser supports passkeys.
     */
    isSupported(): boolean {
        return browserSupportsWebAuthn();
    },

    /**
     * Check if the browser supports passkey autofill.
     */
    async isAutofillSupported(): Promise<boolean> {
        return browserSupportsWebAuthnAutofill();
    },

    /**
     * Register a new passkey for the authenticated user.
     */
    async register(options: RegisterOptions): Promise<RegistrationResponse> {
        if (!this.isSupported()) {
            throw new NotSupportedError();
        }

        // Cancel any pending ceremony
        this.cancel();

        try {
            const routes = resolveRoutes(options, {
                options: defaultRoutes.registerOptions,
                submit: defaultRoutes.registerStore,
            });

            const { options: optionsJSON } =
                await get<RegistrationOptionsResponse>(routes.optionsRoute);

            const credential = await startRegistration({ optionsJSON });

            const request: RegistrationRequest = {
                name: options.name,
                credential,
            };

            return await post<RegistrationResponse>(
                routes.submitRoute,
                request,
            );
        } catch (error) {
            throw toPasskeyError(error);
        }
    },

    /**
     * Verify with a passkey.
     */
    async verify(options: VerifyOptions = {}): Promise<VerifyResponse> {
        if (!this.isSupported()) {
            throw new NotSupportedError();
        }

        // Cancel any pending ceremony (e.g., autofill)
        this.cancel();

        try {
            const routes = resolveRoutes(options, {
                options: defaultRoutes.verifyOptions,
                submit: defaultRoutes.verifySubmit,
            });

            const { options: optionsJSON } = await get<VerifyOptionsResponse>(
                routes.optionsRoute,
            );

            const credential = await startAuthentication({ optionsJSON });

            const request: VerifyRequest = {
                credential,
                remember: resolveRemember(options.remember),
            };

            return await post<VerifyResponse>(routes.submitRoute, request);
        } catch (error) {
            throw toPasskeyError(error);
        }
    },

    /**
     * Enable passkey autofill on the current page.
     *
     * Note that the page must have an input with `autocomplete="email webauthn"` to
     * anchor the browser's passkey picker dropdown.
     *
     * Returns the verification response on success, or `undefined` if autofill
     * is not supported or was cancelled.
     */
    async autofill(
        options: VerifyOptions = {},
    ): Promise<VerifyResponse | undefined> {
        if (!this.isSupported()) {
            return;
        }

        pendingAutofill?.abort();
        const controller = new AbortController();
        pendingAutofill = controller;

        try {
            const supportsAutofill = await this.isAutofillSupported();

            if (controller.signal.aborted || !supportsAutofill) {
                return;
            }

            try {
                const routes = resolveRoutes(options, {
                    options: defaultRoutes.verifyOptions,
                    submit: defaultRoutes.verifySubmit,
                });

                const { options: optionsJSON } =
                    await get<VerifyOptionsResponse>(
                        routes.optionsRoute,
                        controller.signal,
                    );

                if (controller.signal.aborted) {
                    return;
                }

                const credential = await startAuthentication({
                    optionsJSON,
                    useBrowserAutofill: true,
                });

                if (controller.signal.aborted) {
                    return;
                }

                const request: VerifyRequest = {
                    credential,
                    remember: resolveRemember(options.remember),
                };

                return await post<VerifyResponse>(routes.submitRoute, request);
            } catch (error) {
                if (
                    controller.signal.aborted ||
                    (error instanceof Error &&
                        ["AbortError", "NotAllowedError"].includes(error.name))
                ) {
                    return;
                }

                throw toPasskeyError(error);
            }
        } finally {
            if (pendingAutofill === controller) {
                pendingAutofill = null;
            }
        }
    },

    /**
     * Cancel any pending passkey operation.
     */
    cancel(): void {
        pendingAutofill?.abort();
        pendingAutofill = null;
        WebAuthnAbortService.cancelCeremony();
    },
};

const resolveRoutes = (
    options: RouteOverrides,
    defaults: { options: string; submit: string },
): { optionsRoute: string; submitRoute: string } => ({
    optionsRoute: options.routes?.options ?? defaults.options,
    submitRoute: options.routes?.submit ?? defaults.submit,
});
