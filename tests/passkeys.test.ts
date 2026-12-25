import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    vi,
    type Mock,
} from "vitest";
import { Passkeys } from "../src/passkeys";
import { NotSupportedError, PasskeyError, ServerError } from "../src/errors";
import { resetConfig } from "../src/http";
import {
    browserSupportsWebAuthn,
    browserSupportsWebAuthnAutofill,
    startRegistration,
    startAuthentication,
    WebAuthnAbortService,
} from "@simplewebauthn/browser";

describe("Passkeys", () => {
    let fetchMock: Mock;

    beforeEach(() => {
        vi.clearAllMocks();
        (browserSupportsWebAuthn as Mock).mockReturnValue(true);
        (browserSupportsWebAuthnAutofill as Mock).mockResolvedValue(true);

        fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        resetConfig();
        vi.unstubAllGlobals();
    });

    describe("isSupported", () => {
        it("returns true when WebAuthn is supported", () => {
            (browserSupportsWebAuthn as Mock).mockReturnValue(true);

            expect(Passkeys.isSupported()).toBe(true);
        });

        it("returns false when WebAuthn is not supported", () => {
            (browserSupportsWebAuthn as Mock).mockReturnValue(false);

            expect(Passkeys.isSupported()).toBe(false);
        });
    });

    describe("isAutofillSupported", () => {
        it("returns true when autofill is supported", async () => {
            (browserSupportsWebAuthnAutofill as Mock).mockResolvedValue(true);

            expect(await Passkeys.isAutofillSupported()).toBe(true);
        });

        it("returns false when autofill is not supported", async () => {
            (browserSupportsWebAuthnAutofill as Mock).mockResolvedValue(false);

            expect(await Passkeys.isAutofillSupported()).toBe(false);
        });
    });

    describe("register", () => {
        const mockOptionsResponse = {
            options: {
                challenge: "test-challenge",
                rp: { name: "Test App", id: "example.com" },
                user: {
                    id: "user-id",
                    name: "test@example.com",
                    displayName: "Test User",
                },
                pubKeyCredParams: [{ type: "public-key", alg: -7 }],
            },
        };

        const mockCredential = {
            id: "credential-id",
            rawId: "raw-id",
            type: "public-key",
            response: {
                clientDataJSON: "client-data",
                attestationObject: "attestation",
            },
        };

        const mockStoreResponse = {
            id: "passkey-123",
            name: "MacBook Pro",
        };

        it("throws NotSupportedError when WebAuthn is not supported", async () => {
            (browserSupportsWebAuthn as Mock).mockReturnValue(false);

            await expect(
                Passkeys.register({ name: "Test" }),
            ).rejects.toBeInstanceOf(NotSupportedError);
        });

        it("fetches options, registers credential, and stores passkey", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockStoreResponse),
                });
            (startRegistration as Mock).mockResolvedValue(mockCredential);

            const result = await Passkeys.register({ name: "MacBook Pro" });

            expect(fetchMock).toHaveBeenCalledTimes(2);
            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/user/passkeys/options",
                expect.objectContaining({
                    method: "GET",
                    credentials: "same-origin",
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/user/passkeys",
                expect.objectContaining({
                    method: "POST",
                    credentials: "same-origin",
                }),
            );
            expect(startRegistration).toHaveBeenCalledWith({
                optionsJSON: mockOptionsResponse.options,
            });
            expect(result).toEqual(mockStoreResponse);
        });

        it("applies configured fetch options to register requests", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockStoreResponse),
                });
            (startRegistration as Mock).mockResolvedValue(mockCredential);

            Passkeys.configure({
                fetch: {
                    credentials: "include",
                    headers: {
                        "X-Tenant": "tenant-1",
                    },
                },
            });

            await Passkeys.register({ name: "MacBook Pro" });

            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/user/passkeys/options",
                expect.objectContaining({
                    credentials: "include",
                    headers: expect.objectContaining({
                        "X-Tenant": "tenant-1",
                    }),
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/user/passkeys",
                expect.objectContaining({
                    credentials: "include",
                    headers: expect.objectContaining({
                        "X-Tenant": "tenant-1",
                    }),
                }),
            );
        });

        it("allows explicit route overrides per register call", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockStoreResponse),
                });
            (startRegistration as Mock).mockResolvedValue(mockCredential);

            await Passkeys.register({
                name: "MacBook Pro",
                routes: {
                    options: "/user/security/passkeys/options",
                    submit: "/user/security/passkeys",
                },
            });

            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/user/security/passkeys/options",
                expect.objectContaining({
                    method: "GET",
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/user/security/passkeys",
                expect.objectContaining({
                    method: "POST",
                }),
            );
        });
    });

    describe("verify", () => {
        const mockOptionsResponse = {
            options: {
                challenge: "test-challenge",
                rpId: "example.com",
                allowCredentials: [],
            },
        };

        const mockCredential = {
            id: "credential-id",
            rawId: "raw-id",
            type: "public-key",
            response: {
                clientDataJSON: "client-data",
                authenticatorData: "auth-data",
                signature: "signature",
            },
        };

        const mockVerifyResponse = {
            redirect: "/dashboard",
        };

        it("throws NotSupportedError when WebAuthn is not supported", async () => {
            (browserSupportsWebAuthn as Mock).mockReturnValue(false);

            await expect(Passkeys.verify()).rejects.toBeInstanceOf(
                NotSupportedError,
            );
        });

        it("fetches options, authenticates, and verifies", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockVerifyResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            const result = await Passkeys.verify();

            expect(fetchMock).toHaveBeenCalledTimes(2);
            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/passkeys/login/options",
                expect.objectContaining({
                    method: "GET",
                    credentials: "same-origin",
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/login",
                expect.objectContaining({
                    method: "POST",
                    credentials: "same-origin",
                }),
            );
            expect(startAuthentication).toHaveBeenCalledWith({
                optionsJSON: mockOptionsResponse.options,
            });
            expect(result).toEqual(mockVerifyResponse);
        });

        it("rejects with the status when the server refuses the passkey", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: false,
                    status: 422,
                    json: () =>
                        Promise.resolve({ message: "Passkey not recognized." }),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            const error = await Passkeys.verify().catch((e: unknown) => e);

            expect(error).toBeInstanceOf(ServerError);
            expect(error).toMatchObject({
                status: 422,
                message: "Passkey not recognized.",
            });
        });

        it("keeps a failed request as the cause", async () => {
            const failure = new TypeError("Failed to fetch");
            fetchMock.mockRejectedValue(failure);

            const error = await Passkeys.verify().catch((e: unknown) => e);

            expect(error).toBeInstanceOf(PasskeyError);
            expect((error as PasskeyError).cause).toBe(failure);
        });

        it("includes remember when explicitly provided", async () => {
            const mockResponse = { redirect: "/dashboard" };
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.verify({ remember: true });

            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/login",
                expect.objectContaining({
                    body: JSON.stringify({
                        credential: mockCredential,
                        remember: true,
                    }),
                }),
            );
        });

        it("sends remember as false when it is not provided", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockVerifyResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.verify();

            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/login",
                expect.objectContaining({
                    body: JSON.stringify({
                        credential: mockCredential,
                        remember: false,
                    }),
                }),
            );
        });

        it("resolves remember getters when the login request is sent", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockVerifyResponse),
                });

            // Flip the value during the ceremony to prove the getter is read
            // at submit time rather than when verify() was called.
            let remembered = false;
            (startAuthentication as Mock).mockImplementation(async () => {
                remembered = true;
                return mockCredential;
            });

            await Passkeys.verify({ remember: () => remembered });

            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/login",
                expect.objectContaining({
                    body: JSON.stringify({
                        credential: mockCredential,
                        remember: true,
                    }),
                }),
            );
        });

        it("allows explicit route overrides per verify call", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockVerifyResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.verify({
                routes: {
                    options: "/passkeys/confirm/options",
                    submit: "/passkeys/confirm",
                },
            });

            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/passkeys/confirm/options",
                expect.objectContaining({
                    method: "GET",
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/confirm",
                expect.objectContaining({
                    method: "POST",
                }),
            );
        });

        it("supports explicit options and submit route overrides", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockVerifyResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.verify({
                routes: {
                    options: "/custom/options",
                    submit: "/custom/submit",
                },
            });

            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/custom/options",
                expect.objectContaining({
                    method: "GET",
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/custom/submit",
                expect.objectContaining({
                    method: "POST",
                }),
            );
        });

        it("cancels any pending ceremony before starting", async () => {
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockVerifyResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.verify();

            expect(WebAuthnAbortService.cancelCeremony).toHaveBeenCalled();
        });
    });

    describe("autofill", () => {
        const mockOptionsResponse = {
            options: {
                challenge: "test-challenge",
                rpId: "example.com",
                allowCredentials: [],
            },
        };

        const mockCredential = {
            id: "credential-id",
            rawId: "raw-id",
            type: "public-key",
            response: {
                clientDataJSON: "client-data",
                authenticatorData: "auth-data",
                signature: "signature",
            },
        };

        it("returns undefined when WebAuthn is not supported", async () => {
            (browserSupportsWebAuthn as Mock).mockReturnValue(false);

            const result = await Passkeys.autofill();

            expect(result).toBeUndefined();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it("returns undefined when autofill is not supported", async () => {
            (browserSupportsWebAuthnAutofill as Mock).mockResolvedValue(false);

            const result = await Passkeys.autofill();

            expect(result).toBeUndefined();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it("returns the verification response on success", async () => {
            const mockResponse = { redirect: "/dashboard" };
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            const result = await Passkeys.autofill();

            expect(startAuthentication).toHaveBeenCalledWith({
                optionsJSON: mockOptionsResponse.options,
                useBrowserAutofill: true,
            });
            expect(result).toEqual(mockResponse);
        });

        it("includes remember in the autofill request when explicitly provided", async () => {
            const mockResponse = { redirect: "/dashboard" };
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.autofill({ remember: true });

            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/login",
                expect.objectContaining({
                    body: JSON.stringify({
                        credential: mockCredential,
                        remember: true,
                    }),
                }),
            );
        });

        it("allows explicit route overrides per autofill call", async () => {
            const mockResponse = { redirect: "/dashboard" };
            fetchMock
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockOptionsResponse),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockResponse),
                });
            (startAuthentication as Mock).mockResolvedValue(mockCredential);

            await Passkeys.autofill({
                routes: {
                    options: "/passkeys/confirm/options",
                    submit: "/passkeys/confirm",
                },
            });

            expect(fetchMock).toHaveBeenNthCalledWith(
                1,
                "/passkeys/confirm/options",
                expect.objectContaining({
                    method: "GET",
                }),
            );
            expect(fetchMock).toHaveBeenNthCalledWith(
                2,
                "/passkeys/confirm",
                expect.objectContaining({
                    method: "POST",
                }),
            );
        });

        it("throws when an error occurs", async () => {
            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockOptionsResponse),
            });

            const error = new Error("Test error");
            (startAuthentication as Mock).mockRejectedValue(error);

            await expect(Passkeys.autofill()).rejects.toThrow();
        });

        it("returns undefined on AbortError without throwing", async () => {
            fetchMock.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockOptionsResponse),
            });

            const abortError = new Error("Aborted");
            abortError.name = "AbortError";
            (startAuthentication as Mock).mockRejectedValue(abortError);

            const result = await Passkeys.autofill();

            expect(result).toBeUndefined();
        });

        it("does not start authentication if verify() runs while options are still loading", async () => {
            const autofillOptions = {
                options: {
                    challenge: "autofill-challenge",
                    rpId: "example.com",
                    allowCredentials: [],
                },
            };
            const verifyOptions = {
                options: {
                    challenge: "verify-challenge",
                    rpId: "example.com",
                    allowCredentials: [],
                },
            };
            const verifyResponse = { redirect: "/dashboard" };

            let resolveAutofillOptions!: (value: unknown) => void;
            let markAutofillFetched!: () => void;
            const autofillFetchStarted = new Promise<void>((resolve) => {
                markAutofillFetched = resolve;
            });
            let autofillSignal: AbortSignal | undefined;

            fetchMock
                .mockImplementationOnce((_url: string, init?: RequestInit) => {
                    autofillSignal = init?.signal ?? undefined;
                    markAutofillFetched();

                    return new Promise((resolve) => {
                        resolveAutofillOptions = resolve;
                    });
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(verifyOptions),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(verifyResponse),
                });

            let resolveVerifyAuth!: (value: unknown) => void;
            let markVerifyPromptOpened!: () => void;
            const verifyPromptOpened = new Promise<void>((resolve) => {
                markVerifyPromptOpened = resolve;
            });
            (startAuthentication as Mock).mockImplementationOnce(() => {
                markVerifyPromptOpened();

                return new Promise((resolve) => {
                    resolveVerifyAuth = resolve;
                });
            });

            const autofillPromise = Passkeys.autofill();
            await autofillFetchStarted;

            const verifyPromise = Passkeys.verify();
            await verifyPromptOpened;

            expect(autofillSignal?.aborted).toBe(true);

            // Simulate the slow autofill options response arriving while verify()'s prompt is open.
            resolveAutofillOptions({
                ok: true,
                json: () => Promise.resolve(autofillOptions),
            });

            expect(await autofillPromise).toBeUndefined();
            expect(startAuthentication).toHaveBeenCalledTimes(1);
            expect(startAuthentication).toHaveBeenCalledWith({
                optionsJSON: verifyOptions.options,
            });

            resolveVerifyAuth(mockCredential);
            expect(await verifyPromise).toEqual(verifyResponse);
        });

        it("returns undefined without throwing when cancel() aborts the options request", async () => {
            let markAutofillFetched!: () => void;
            const autofillFetchStarted = new Promise<void>((resolve) => {
                markAutofillFetched = resolve;
            });

            fetchMock.mockImplementationOnce(
                (_url: string, init?: RequestInit) => {
                    markAutofillFetched();

                    return new Promise((_resolve, reject) => {
                        init?.signal?.addEventListener("abort", () => {
                            reject(new Error("Request aborted"));
                        });
                    });
                },
            );

            const autofillPromise = Passkeys.autofill();
            await autofillFetchStarted;

            Passkeys.cancel();

            expect(await autofillPromise).toBeUndefined();
            expect(startAuthentication).not.toHaveBeenCalled();
        });

        it("does not fetch options if cancel() is called while checking autofill support", async () => {
            let resolveSupport!: (value: boolean) => void;
            (browserSupportsWebAuthnAutofill as Mock).mockImplementationOnce(
                () =>
                    new Promise<boolean>((resolve) => {
                        resolveSupport = resolve;
                    }),
            );

            const autofillPromise = Passkeys.autofill();

            Passkeys.cancel();
            resolveSupport(true);

            expect(await autofillPromise).toBeUndefined();
            expect(fetchMock).not.toHaveBeenCalled();
            expect(startAuthentication).not.toHaveBeenCalled();
        });

        it("cancels an earlier pending autofill call when autofill() is called again", async () => {
            const firstOptions = {
                options: {
                    challenge: "first-challenge",
                    rpId: "example.com",
                    allowCredentials: [],
                },
            };
            const secondOptions = {
                options: {
                    challenge: "second-challenge",
                    rpId: "example.com",
                    allowCredentials: [],
                },
            };
            const mockResponse = { redirect: "/dashboard" };

            let resolveFirstOptions!: (value: unknown) => void;
            let markFirstFetched!: () => void;
            const firstFetchStarted = new Promise<void>((resolve) => {
                markFirstFetched = resolve;
            });
            let firstSignal: AbortSignal | undefined;

            fetchMock
                .mockImplementationOnce((_url: string, init?: RequestInit) => {
                    firstSignal = init?.signal ?? undefined;
                    markFirstFetched();

                    return new Promise((resolve) => {
                        resolveFirstOptions = resolve;
                    });
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(secondOptions),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockResponse),
                });

            (startAuthentication as Mock).mockResolvedValueOnce(mockCredential);

            const firstPromise = Passkeys.autofill();
            await firstFetchStarted;

            const secondPromise = Passkeys.autofill();
            expect(firstSignal?.aborted).toBe(true);

            resolveFirstOptions({
                ok: true,
                json: () => Promise.resolve(firstOptions),
            });

            expect(await firstPromise).toBeUndefined();
            expect(await secondPromise).toEqual(mockResponse);
            expect(startAuthentication).toHaveBeenCalledTimes(1);
            expect(startAuthentication).toHaveBeenCalledWith({
                optionsJSON: secondOptions.options,
                useBrowserAutofill: true,
            });
        });
    });

    describe("cancel", () => {
        it("calls WebAuthnAbortService.cancelCeremony", () => {
            Passkeys.cancel();

            expect(WebAuthnAbortService.cancelCeremony).toHaveBeenCalled();
        });
    });
});
