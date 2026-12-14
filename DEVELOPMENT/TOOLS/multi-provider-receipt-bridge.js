// ==UserScript==
// @name         Multi-Payer Receipt Bridge
// @namespace    https://mini-screens.yodawy.com/
// @version      1
// @author       Mohamed Saleh
// @description  Transfer verified A4 receipts for supported NiceDeer payers to matching MiniScreens approval tasks.
// @match        https://nicedeer.net/Apps/NewPharmacy/Claim/*
// @match        https://mini-screens.yodawy.com/approval-task-view/*
// @run-at       document-start
// @noframes
// ==/UserScript==

(async () => {
    'use strict';

    const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    const TOOL_ID = 'TOOL-024';
    const sharedStore = page.YODAWY_SHARED_STORE;
    if (!sharedStore || typeof sharedStore.get !== 'function' || typeof sharedStore.set !== 'function' || typeof sharedStore.remove !== 'function' || typeof sharedStore.list !== 'function' || typeof sharedStore.listen !== 'function' || typeof sharedStore.unlisten !== 'function') {
        throw new Error('YODAWY shared Tampermonkey storage is unavailable.');
    }
    const registry = page.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID]) return;
    let destroyed = false;
    const cleanups = [];
    let destroyTask = null;
    const registerCleanup = cleanup => {
        if (destroyed) Promise.resolve().then(cleanup).catch(() => {});
        else cleanups.push(cleanup);
    };
    let instance;
    instance = {
        destroy: async () => {
            if (destroyTask) return destroyTask;
            destroyed = true;
            destroyTask = (async () => {
                for (const cleanup of cleanups.splice(0).reverse()) {
                    try { await cleanup(); } catch {}
                }
                if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
                return true;
            })();
            return destroyTask;
        }
    };
    registry[TOOL_ID] = instance;
    const PREFIX = 'yd_multi_payer_receipt_bridge_v1:';
    const TARGET_PREFIX = `${PREFIX}target:`;
    const PAYLOAD_PREFIX = `${PREFIX}payload:`;
    const STATUS_PREFIX = `${PREFIX}status:`;
    const CHUNK_PREFIX = `${PREFIX}chunk:`;
    const CLAIM_PREFIX = `${PREFIX}claim:`;
    const TARGET_TTL = 120000;
    const TRANSFER_TTL = 5 * 60 * 1000;
    const RESPONSE_TIMEOUT = 4 * 60 * 1000;
    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    const CHUNK_SIZE = 60000;
    const IS_NICE_DEER = location.hostname === 'nicedeer.net';
    const IS_MINI_SCREENS = location.hostname === 'mini-screens.yodawy.com';
    const RUNTIME_ENVIRONMENT = (() => {
        try {
            const host = new URL(page.YODAWY_CLOUDFLARE_CONFIG?.API_BASE || '').hostname.toLowerCase();
            if (host.startsWith('yodawy-dashboard-dev.')) return 'DEVELOPMENT';
            if (host === 'yodawy-dashboard.m-saleh-yodawy.workers.dev') return 'PRODUCTION';
        } catch {}
        return 'UNKNOWN';
    })();
    const GUARD = '__YD_MULTI_PAYER_RECEIPT_BRIDGE_V1__';
    const LEGACY_GUARD = '__YD_ND_RECEIPT_BRIDGE_V1__';

    if (page[GUARD] || page[LEGACY_GUARD]) {
        if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
        throw new Error('A standalone or previous receipt bridge is already running. Disable it before using the Dashboard tool.');
    }
    page[GUARD] = true;
    page[LEGACY_GUARD] = true;
    registerCleanup(() => {
        if (page[GUARD]) delete page[GUARD];
        if (page[LEGACY_GUARD]) delete page[LEGACY_GUARD];
    });

    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const gmGet = async key => await sharedStore.get(key, null);
    const gmSet = async (key, value) => await sharedStore.set(key, value);
    const gmDelete = async key => await sharedStore.remove(key);
    const gmList = async () => await sharedStore.list();

    const ready = async () => {
        if (document.readyState !== 'loading') return;
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    };

    const waitFor = async (fn, timeout = 30000, interval = 200) => {
        const end = Date.now() + timeout;

        while (Date.now() < end && !destroyed) {
            const value = await fn();
            if (value) return value;
            await delay(interval);
        }

        if (destroyed) throw new Error('NiceDeer Receipt Bridge was stopped.');
        throw new Error('The required page element did not become available.');
    };

    const toast = async (message, type = 'info') => {
        await ready();
        if (!document.body) return;

        let node = document.getElementById('yd-nd-receipt-bridge-toast');

        if (!node) {
            node = document.createElement('div');
            node.id = 'yd-nd-receipt-bridge-toast';

            Object.assign(node.style, {
                position: 'fixed',
                top: '18px',
                right: '20px',
                zIndex: '2147483647',
                maxWidth: '440px',
                padding: '13px 17px',
                borderRadius: '10px',
                color: '#fff',
                background: '#20242c',
                boxShadow: '0 6px 24px #0004',
                font: '600 12px/1.5 Arial,sans-serif',
                whiteSpace: 'pre-wrap'
            });

            document.body.appendChild(node);
        }

        node.style.borderLeft = `4px solid ${type === 'success' ? '#16a36a' : type === 'error' ? '#dc4343' : '#875a7b'}`;
        node.textContent = message;
        node.style.display = 'block';

        clearTimeout(node._ydTimer);
        node._ydTimer = setTimeout(() => {
            node.style.display = 'none';
        }, 10000);
    };

    const randomId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

    const normalizeFilename = value => String(value || '')
        .replace(/^UTF-8''/i, '')
        .replace(/^"|"$/g, '')
        .split(/[\\/]/)
        .pop()
        .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_');

    const getFilename = disposition => {
        const value = String(disposition || '');
        const extended = value.match(/filename\*\s*=\s*([^;]+)/i);
        const regular = value.match(/filename\s*=\s*("[^"]+"|[^;]+)/i);
        const raw = String(extended?.[1] || regular?.[1] || '').trim().replace(/^UTF-8''/i, '');

        try {
            return normalizeFilename(decodeURIComponent(raw));
        } catch {
            return normalizeFilename(raw);
        }
    };

    const getReceiptInfo = body => {
        let data;

        if (typeof body === 'string') {
            try {
                data = JSON.parse(body);
            } catch {
                try {
                    data = Object.fromEntries(new URLSearchParams(body));
                } catch {
                    return null;
                }
            }
        } else if (body instanceof URLSearchParams) {
            data = Object.fromEntries(body.entries());
        } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
            data = Object.fromEntries(body.entries());
        }

        if (!data || data.isMiniReceipt !== false && String(data.isMiniReceipt).toLowerCase() !== 'false') return null;

        return {
            claimId: String(data.Claimidstr || data.ClaimId || data.claimId || '')
        };
    };

    const isReceiptUrl = value => {
        try {
            const url = new URL(value, location.href);

            return url.origin === 'https://nicedeer.net' &&
                url.pathname.toLowerCase() === '/apps/newpharmacy/report/printreceipt';
        } catch {
            return false;
        }
    };

    const normalizeIdentity = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const normalizeDigits = value => String(value || '').replace(/\D/g, '');

    const getNiceDeerField = label => {
        const key = normalizeIdentity(label);

        const node = [...document.querySelectorAll('.ColumnToRowTablet > label')]
            .find(element => normalizeIdentity(element.textContent) === key);

        return String(node?.parentElement?.querySelector('label.NDClaimIDResult')?.textContent || '').trim();
    };

    const getNiceDeerIdentity = () => ({
        payer: getNiceDeerField('Payer'),
        cardNo: getNiceDeerField('Card no')
    });

    const verifyPatientIdentity = (target, identity) => {
        const payerMatches =
            normalizeIdentity(target?.payer) &&
            normalizeIdentity(identity?.payer) &&
            normalizeIdentity(target.payer) === normalizeIdentity(identity.payer);

        const cardNo = normalizeDigits(identity?.cardNo);
        const references = [target?.reference, target?.partnerCard].map(normalizeDigits).filter(Boolean);

        return Boolean(payerMatches && cardNo && references.includes(cardNo));
    };

    const blobToBase64 = async blob => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';

        for (let index = 0; index < bytes.length; index += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
        }

        return btoa(binary);
    };

    const base64ToBlob = (value, type) => {
        const binary = atob(value);
        const bytes = new Uint8Array(binary.length);

        for (let index = 0; index < binary.length; index++) {
            bytes[index] = binary.charCodeAt(index);
        }

        return new Blob([bytes], { type: type || 'application/pdf' });
    };

    const setTransferStatus = async (transferId, status, message, details = {}) => {
        await gmSet(`${STATUS_PREFIX}${transferId}`, {
            transferId,
            status,
            message,
            updatedAt: Date.now(),
            ...details
        });
    };

    const getActiveTargets = async () => {
        const keys = (await gmList()).filter(key => key.startsWith(TARGET_PREFIX));

        const records = await Promise.all(
            keys.map(async key => ({
                key,
                value: await gmGet(key)
            }))
        );

        return records.filter(item =>
            item.value &&
            Date.now() - Number(item.value.updatedAt || 0) <= TARGET_TTL
        );
    };

    const cleanupPayload = async (targetToken, meta) => {
        const tasks = [];

        for (let index = 0; index < Number(meta.chunks || 0); index++) {
            tasks.push(gmDelete(`${CHUNK_PREFIX}${meta.transferId}:${index}`));
        }

        tasks.push(gmDelete(`${PAYLOAD_PREFIX}${targetToken}`));

        await Promise.all(tasks);
    };

    if (IS_MINI_SCREENS) {
        const taskMatch = location.pathname.match(/^\/approval-task-view\/(\d+)/i);
        if (!taskMatch) return;

        const taskId = taskMatch[1];
        const tabStorageKey = `${PREFIX}tab-id`;
        let tabId = '';

        try {
            tabId = page.sessionStorage.getItem(tabStorageKey) || '';

            if (!tabId) {
                tabId = randomId();
                page.sessionStorage.setItem(tabStorageKey, tabId);
            }
        } catch {
            tabId = randomId();
        }

        const pageInstanceId = randomId();
        const targetKey = `${TARGET_PREFIX}${tabId}`;
        const payloadKey = `${PAYLOAD_PREFIX}${tabId}`;

        let heartbeatTimer;
        let listenerId;
        let processing = false;
        let wireRoot;
        let wireId;

        const getAttachmentInput = () =>
            document.querySelector('#file-upload[type="file"][accept*="application/pdf"]');

        const findWireRoot = element => {
            let node = element;

            while (node && node !== document.documentElement) {
                if (node.getAttribute?.('wire:id')) return node;
                node = node.parentElement;
            }

            return null;
        };

        const getWireComponent = id => {
            try {
                return id && page.Livewire?.find?.(id) || null;
            } catch {
                return null;
            }
        };

        const readWire = (name, id = wireId) => {
            try {
                return getWireComponent(id)?.get?.(name) ?? null;
            } catch {
                return null;
            }
        };

        const getAttachmentRows = root =>
            [...(root || document).querySelectorAll('.file-item')];

        const getSsInputs = row =>
            [...(row || document).querySelectorAll('input[type="text"]')]
                .filter(input => /^attachments\.\d+\.ssNumber$/.test(input.getAttribute('wire:model.lazy') || ''));

        const getRowNumber = row => {
            const input = getSsInputs(row)[0];

            if (input) return String(input.value || '').trim();

            return String(row.querySelector('.file-info')?.textContent || '').trim();
        };

        const getTaskContext = async () => {
            const result = {
                taskId,
                prescriptionId: String(readWire('prescriptionId') || ''),
                payer: '',
                reference: '',
                partnerCard: ''
            };

            const roots = [...document.querySelectorAll('[wire\\:id]')];

            for (const root of roots) {
                const id = root.getAttribute('wire:id');
                const component = getWireComponent(id);

                if (!component) continue;

                try {
                    const prescription = String(
                        component.get('prescription_id') ||
                        component.get('prescriptionId') ||
                        ''
                    );

                    const payer = String(component.get('payer') || '');

                    if (payer && (!result.prescriptionId || !prescription || prescription === result.prescriptionId)) {
                        result.payer = payer;
                        result.reference = String(
                            component.get('sec_reference') ||
                            component.get('reference') ||
                            ''
                        );
                        result.partnerCard = String(
                            component.get('partner_card') ||
                            component.get('partnerCard') ||
                            ''
                        );

                        break;
                    }
                } catch {}
            }

            return result;
        };

        const cleanup = async meta => {
            const tasks = [];

            for (let index = 0; index < Number(meta.chunks || 0); index++) {
                tasks.push(gmDelete(`${CHUNK_PREFIX}${meta.transferId}:${index}`));
            }

            tasks.push(gmDelete(payloadKey));

            await Promise.all(tasks);
        };

        const handlePayload = async meta => {
            if (processing || !meta || meta.targetToken !== tabId) return;

            const claimKey = `${CLAIM_PREFIX}${meta.transferId}`;

            if (String(meta.targetPageInstanceId || '') !== pageInstanceId) {
                await setTransferStatus(meta.transferId, 'reloaded', 'The MiniScreens page instance changed. Automatic retry was stopped.', {
                    taskId,
                    claimId: meta.claimId,
                    uploaded: false,
                    reloaded: true
                });

                await cleanup(meta).catch(() => {});
                return;
            }

            if (await gmGet(claimKey)) return;

            processing = true;
            let fileUploaded = false;

            try {
                await gmSet(claimKey, {
                    state: 'claimed',
                    taskId,
                    claimId: meta.claimId,
                    pageInstanceId,
                    createdAt: Date.now()
                });

                if (String(meta.taskId) !== taskId) {
                    throw new Error('The MiniScreens task does not match this receipt.');
                }

                if (!/^\d{5,20}$/.test(String(meta.claimId || ''))) {
                    throw new Error('The NiceDeer Claim ID is invalid.');
                }

                if (Date.now() - Number(meta.createdAt || 0) > TRANSFER_TTL) {
                    throw new Error('The receipt transfer expired. Print the receipt again.');
                }

                if (!Number.isFinite(meta.size) || meta.size < 100 || meta.size > MAX_FILE_SIZE) {
                    throw new Error('The PDF size is outside the supported limit.');
                }

                const currentInput = await waitFor(getAttachmentInput, 30000);

                wireRoot = findWireRoot(currentInput);
                wireId = wireRoot?.getAttribute('wire:id') || '';

                if (!wireId) {
                    throw new Error('The native MiniScreens attachment component was not found.');
                }

                if (String(readWire('approvalTaskId') || '') !== taskId) {
                    throw new Error('MiniScreens task identity could not be verified.');
                }

                if (String(readWire('prescriptionId') || '') !== String(meta.prescriptionId || '')) {
                    throw new Error('The MiniScreens prescription changed after the receipt was printed.');
                }

                const context = await getTaskContext();

                if (!context.payer || !(context.reference || context.partnerCard)) {
                    throw new Error('MiniScreens payer and patient reference could not be verified.');
                }

                if (normalizeIdentity(context.payer) !== normalizeIdentity(meta.payer)) {
                    throw new Error('The payer on MiniScreens does not match the NiceDeer payer. No file was uploaded.');
                }

                const taskReferences = [context.reference, context.partnerCard].map(normalizeDigits).filter(Boolean);
                const receiptCard = normalizeDigits(meta.patientCard);

                if (!receiptCard || !taskReferences.includes(receiptCard)) {
                    throw new Error('The NiceDeer Card Number does not match the MiniScreens Reference or Partner Card. No file was uploaded.');
                }

                const rowsBefore = getAttachmentRows(wireRoot);

                if (rowsBefore.some(row => getRowNumber(row) === String(meta.claimId))) {
                    throw new Error(`Claim ID ${meta.claimId} is already attached to this task.`);
                }

                const attachmentsBefore = readWire('attachments');

                if (!Array.isArray(attachmentsBefore)) {
                    throw new Error('MiniScreens attachment state could not be read before upload.');
                }

                if (attachmentsBefore.some(item => item?.url && !String(item.ssNumber || '').trim())) {
                    throw new Error('An existing attachment has an empty ssNumber. Complete or remove that attachment before adding another receipt, to avoid duplicate files.');
                }

                const chunks = [];

                for (let index = 0; index < Number(meta.chunks); index++) {
                    const chunk = await gmGet(`${CHUNK_PREFIX}${meta.transferId}:${index}`);

                    if (typeof chunk !== 'string') {
                        throw new Error('The PDF transfer data is incomplete.');
                    }

                    chunks.push(chunk);
                }

                const blob = base64ToBlob(chunks.join(''), 'application/pdf');

                if (blob.size !== meta.size || await blob.slice(0, 5).text() !== '%PDF-') {
                    throw new Error('The received file is not a valid PDF.');
                }

                const filename = normalizeFilename(meta.filename || `${meta.claimId}_Receipt.pdf`);

                if (!filename.toLowerCase().endsWith('.pdf') || !filename.startsWith(String(meta.claimId))) {
                    throw new Error('The PDF filename does not match the NiceDeer Claim ID.');
                }

                const previousUrls = new Set(
                    attachmentsBefore.map(item => String(item?.url || '')).filter(Boolean)
                );

                const FileClass = page.File || File;
                const DataTransferClass = page.DataTransfer || DataTransfer;
                const file = new FileClass([blob], filename, {
                    type: 'application/pdf',
                    lastModified: Date.now()
                });

                const transfer = new DataTransferClass();
                transfer.items.add(file);

                try {
                    currentInput.files = transfer.files;
                } catch {
                    Object.defineProperty(currentInput, 'files', {
                        configurable: true,
                        value: transfer.files
                    });
                }

                await toast(`Uploading ${filename} to MiniScreens task ${taskId}...`);

                currentInput.dispatchEvent(new page.Event('input', { bubbles: true }));
                currentInput.dispatchEvent(new page.Event('change', { bubbles: true }));

                const uploaded = await waitFor(() => {
                    const state = readWire('attachments', wireId);

                    if (!Array.isArray(state)) return null;

                    const added = state
                        .map((item, index) => ({ item, index }))
                        .filter(entry => entry.item?.url && !previousUrls.has(String(entry.item.url)));

                    if (added.length !== 1) return null;

                    return {
                        state,
                        attachmentIndex: added[0].index,
                        attachment: added[0].item
                    };
                }, 120000, 300);

                fileUploaded = true;

                await gmSet(claimKey, {
                    state: 'uploaded',
                    taskId,
                    claimId: meta.claimId,
                    pageInstanceId,
                    uploaded: true,
                    createdAt: Date.now()
                });

                await setTransferStatus(meta.transferId, 'uploaded', 'PDF uploaded. Saving the NiceDeer Claim ID...', {
                    taskId,
                    claimId: meta.claimId,
                    filename,
                    uploaded: true
                });

                const attachmentIndex = uploaded.attachmentIndex;
                const expectedModel = `attachments.${attachmentIndex}.ssNumber`;

                const getSsNumberInput = () =>
                    [...(findWireRoot(getAttachmentInput()) || document).querySelectorAll('input[type="text"]')]
                        .find(input => input.getAttribute('wire:model.lazy') === expectedModel);

                const numberInput = await waitFor(getSsNumberInput, 30000, 250);
                const nativeSetter = Object.getOwnPropertyDescriptor(page.HTMLInputElement.prototype, 'value')?.set;

                if (nativeSetter) {
                    nativeSetter.call(numberInput, String(meta.claimId));
                } else {
                    numberInput.value = String(meta.claimId);
                }

                numberInput.dispatchEvent(new page.Event('input', { bubbles: true }));
                numberInput.dispatchEvent(new page.Event('change', { bubbles: true }));
                numberInput.dispatchEvent(new page.Event('blur'));

                let parentRoot = (findWireRoot(getAttachmentInput()) || wireRoot)?.parentElement || null;

                while (parentRoot && parentRoot !== document.documentElement && !parentRoot.getAttribute('wire:id')) {
                    parentRoot = parentRoot.parentElement;
                }

                const parentWireId = parentRoot?.getAttribute('wire:id') || '';

                if (!parentWireId) {
                    throw new Error('The PDF is uploaded, but the MiniScreens parent task component could not be found.');
                }

                const saved = await waitFor(() => {
                    const childState = readWire('attachments', wireId);
                    const parentState = readWire('attachments', parentWireId);
                    const input = getSsNumberInput();

                    const childSaved = Array.isArray(childState) &&
                        String(childState[attachmentIndex]?.ssNumber || '') === String(meta.claimId);

                    const parentSaved = Array.isArray(parentState) &&
                        String(parentState[attachmentIndex]?.ssNumber || '') === String(meta.claimId);

                    const inputSaved = String(input?.value || '').trim() === String(meta.claimId);

                    return childSaved && parentSaved && inputSaved;
                }, 60000, 300);

                if (!saved) {
                    throw new Error('The PDF is uploaded, but MiniScreens did not confirm the Claim ID in both Livewire components. The attachment was retained; check ssNumber before submitting.');
                }

                await gmSet(claimKey, {
                    state: 'complete',
                    taskId,
                    claimId: meta.claimId,
                    pageInstanceId,
                    uploaded: true,
                    createdAt: Date.now()
                });

                await setTransferStatus(meta.transferId, 'success', `PDF and Claim ID ${meta.claimId} were saved to task ${taskId}.`, {
                    taskId,
                    claimId: meta.claimId,
                    filename,
                    uploaded: true
                });

                await toast(`Receipt uploaded and verified.\nClaim ID: ${meta.claimId}\nTask ID: ${taskId}`, 'success');

            } catch (error) {
                await gmSet(claimKey, {
                    state: fileUploaded ? 'partial' : 'failed',
                    taskId,
                    claimId: meta.claimId,
                    pageInstanceId,
                    uploaded: fileUploaded,
                    message: error.message || 'MiniScreens upload failed.',
                    createdAt: Date.now()
                }).catch(() => {});

                await setTransferStatus(meta.transferId, fileUploaded ? 'partial' : 'error', error.message || 'MiniScreens upload failed.', {
                    taskId,
                    claimId: meta.claimId,
                    uploaded: fileUploaded
                });

                await toast(
                    fileUploaded
                        ? `PDF uploaded, but Claim ID verification needs attention.\n${error.message || ''}`
                        : error.message || 'MiniScreens upload failed.',
                    'error'
                );

            } finally {
                if (meta) await cleanup(meta).catch(() => {});
                processing = false;
            }
        };

        await ready();

        try {
            const previousPayload = await gmGet(payloadKey);

            if (previousPayload && String(previousPayload.targetPageInstanceId || '') !== pageInstanceId) {
                const previousClaim = await gmGet(`${CLAIM_PREFIX}${previousPayload.transferId}`);
                const previousStatus = await gmGet(`${STATUS_PREFIX}${previousPayload.transferId}`);
                const wasUploaded = Boolean(previousClaim?.uploaded || previousStatus?.uploaded);

                if (!['success', 'partial'].includes(previousStatus?.status)) {
                    await setTransferStatus(
                        previousPayload.transferId,
                        wasUploaded ? 'partial' : 'reloaded',
                        wasUploaded
                            ? 'The PDF was already uploaded before MiniScreens reloaded. Automatic retry was stopped.'
                            : 'MiniScreens reloaded before the transfer completed. Automatic retry was stopped.',
                        {
                            taskId,
                            claimId: previousPayload.claimId,
                            uploaded: wasUploaded,
                            reloaded: true
                        }
                    );
                }

                await cleanupPayload(tabId, previousPayload);
            }

            const fileInput = await waitFor(getAttachmentInput, 45000);

            wireRoot = findWireRoot(fileInput);
            wireId = wireRoot?.getAttribute('wire:id') || '';

            if (!wireId || String(readWire('approvalTaskId') || '') !== taskId) {
                throw new Error('The MiniScreens attachment component and task URL could not be matched.');
            }

            const prescriptionId = String(readWire('prescriptionId') || '');

            if (!prescriptionId) {
                throw new Error('The MiniScreens prescription ID could not be verified.');
            }

            const taskContext = await waitFor(async () => {
                const value = await getTaskContext();
                return value.payer && (value.reference || value.partnerCard) ? value : null;
            }, 30000, 250);

            const target = {
                tabId,
                pageInstanceId,
                taskId,
                prescriptionId,
                payer: taskContext.payer,
                reference: taskContext.reference,
                partnerCard: taskContext.partnerCard,
                url: location.href,
                updatedAt: Date.now()
            };

            listenerId = sharedStore.listen(payloadKey, (key, oldValue, newValue) => {
                if (newValue) void handlePayload(newValue);
            });

            await gmSet(targetKey, target);

            heartbeatTimer = setInterval(() => {
                target.updatedAt = Date.now();
                void gmSet(targetKey, target);
            }, 20000);

            let targetCleaned = false;
            const cleanupTarget = async () => {
                if (targetCleaned) return;
                targetCleaned = true;
                clearInterval(heartbeatTimer);
                if (listenerId) {
                    try { sharedStore.unlisten(listenerId); } catch {}
                }
                await gmDelete(targetKey).catch(() => {});
            };
            const handlePageHide = () => { void cleanupTarget(); };
            registerCleanup(async () => {
                page.removeEventListener('pagehide', handlePageHide);
                await cleanupTarget();
            });
            page.addEventListener('pagehide', handlePageHide, { once: true });

            await toast(`Multi-Payer Receipt Bridge is ready.\nTask ID: ${taskId}`);

        } catch (error) {
            await gmDelete(targetKey).catch(() => {});
            await toast(error.message || 'Unable to prepare MiniScreens attachment target.', 'error');
        }

        return;
    }

    if (!IS_NICE_DEER) return;

    const capturedRequests = new WeakSet();
    let activeTransfer = false;
    let receiptFlow = null;
    let fallbackObjectUrl = '';

    const showFallbackDownload = async (blob, filename) => {
        await ready();

        if (!document.body) return;

        if (fallbackObjectUrl) URL.revokeObjectURL(fallbackObjectUrl);

        fallbackObjectUrl = URL.createObjectURL(blob);

        let box = document.getElementById('yd-nd-receipt-fallback');

        if (!box) {
            box = document.createElement('div');
            box.id = 'yd-nd-receipt-fallback';

            Object.assign(box.style, {
                position: 'fixed',
                top: '76px',
                right: '20px',
                zIndex: '2147483647',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                maxWidth: '460px',
                padding: '12px 14px',
                border: '1px solid #e6dce7',
                borderRadius: '10px',
                background: '#fff',
                color: '#20242c',
                boxShadow: '0 8px 28px #0003',
                font: '600 12px Arial,sans-serif'
            });

            const label = document.createElement('span');
            label.id = 'yd-nd-receipt-fallback-label';
            label.style.flex = '1';

            const link = document.createElement('a');
            link.id = 'yd-nd-receipt-fallback-link';
            link.textContent = 'Download PDF';

            Object.assign(link.style, {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '32px',
                padding: '0 12px',
                borderRadius: '7px',
                background: '#875a7b',
                color: '#fff',
                textDecoration: 'none',
                whiteSpace: 'nowrap'
            });

            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = '×';

            Object.assign(close.style, {
                border: '0',
                background: 'transparent',
                color: '#777',
                fontSize: '20px',
                cursor: 'pointer'
            });

            close.addEventListener('click', () => {
                box.remove();

                if (fallbackObjectUrl) URL.revokeObjectURL(fallbackObjectUrl);

                fallbackObjectUrl = '';
            });

            box.append(label, link, close);
            document.body.appendChild(box);
        }

        box.querySelector('#yd-nd-receipt-fallback-label').textContent = `Automatic upload blocked or unavailable: ${filename}`;

        const link = box.querySelector('#yd-nd-receipt-fallback-link');
        link.href = fallbackObjectUrl;
        link.download = filename;
        box.style.display = 'flex';
    };

    const finishReceiptFlow = () => {
        receiptFlow = null;
        silenceReceiptPopups();
    };

    const isVisible = element =>
        Boolean(element && (element.classList.contains('show') || element.getClientRects().length));

    const SILENT_POPUP_CLASS = 'yd-nd-receipt-silent-popup';
    const SILENT_BACKDROP_CLASS = 'yd-nd-receipt-silent-backdrop';
    const SILENT_STYLE_ID = 'yd-nd-receipt-silent-style';

    const installSilentPopupStyle = () => {
        if (document.getElementById(SILENT_STYLE_ID)) return;

        const style = document.createElement('style');
        style.id = SILENT_STYLE_ID;
        style.textContent = `
            .${SILENT_POPUP_CLASS}{visibility:hidden!important;opacity:0!important;pointer-events:none!important}
            .${SILENT_BACKDROP_CLASS}{visibility:hidden!important;opacity:0!important;pointer-events:none!important}
        `;

        const root = document.documentElement || document.head;

        if (root) root.appendChild(style);
    };

    const silenceReceiptPopups = () => {
        installSilentPopupStyle();

        const receiptModal = document.getElementById('genericErrorPopUp');
        const receiptTitle = String(document.getElementById('errorTitle')?.textContent || '').trim().toLowerCase();
        const receiptEnglish = String(document.getElementById('errorEn')?.textContent || '').trim().toLowerCase();
        const receiptArabic = String(document.getElementById('errorAr')?.textContent || '').trim();

        const isReceiptMessage = receiptTitle === 'receipt' && (
            receiptEnglish.includes('beneficiary has the right to view this invoice') ||
            (receiptEnglish.includes('invoice') && receiptArabic.includes('الفاتورة'))
        );

        const typeModal = document.getElementById('ReplaceType');
        const typeTitle = String(typeModal?.querySelector('.lablel_popup_title')?.textContent || '').trim().toLowerCase();
        const hasA4Action = Boolean(typeModal?.querySelector('button[onclick*="PrintReceipt(false)"]'));
        const isReceiptType = typeTitle === 'receipt type' && hasA4Action;

        if (receiptModal) {
            receiptModal.classList.toggle(
                SILENT_POPUP_CLASS,
                Boolean(receiptFlow?.active && isReceiptMessage)
            );
        }

        if (typeModal) {
            typeModal.classList.toggle(
                SILENT_POPUP_CLASS,
                Boolean(receiptFlow?.active && isReceiptType)
            );
        }

        const shouldHideBackdrop = Boolean(receiptFlow?.active && !receiptFlow.requestStarted);

        document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
            backdrop.classList.toggle(SILENT_BACKDROP_CLASS, shouldHideBackdrop);
        });
    };

    installSilentPopupStyle();

    const silentPopupObserver = new MutationObserver(silenceReceiptPopups);

    silentPopupObserver.observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style']
    });
    registerCleanup(() => {
        silentPopupObserver.disconnect();
        finishReceiptFlow();
        document.getElementById(SILENT_STYLE_ID)?.remove();
    });

    const closeModal = async modal => {
        if (!modal) return;

        try {
            const jquery = page.jQuery || page.$;

            if (typeof jquery === 'function' && jquery.fn?.modal) {
                jquery(modal).modal('hide');
            } else {
                const instance = page.bootstrap?.Modal?.getInstance?.(modal) ||
                    page.bootstrap?.Modal?.getOrCreateInstance?.(modal);

                instance?.hide?.();
            }
        } catch {}

        const hidden = await waitFor(() => !isVisible(modal), 1800, 60).catch(() => false);

        if (!hidden) {
            modal.classList.remove('show');
            modal.style.display = 'none';
            modal.setAttribute('aria-hidden', 'true');
            modal.removeAttribute('aria-modal');
        }

        const anotherModalVisible = [...document.querySelectorAll('.modal')]
            .some(item => item !== modal && isVisible(item));

        if (!anotherModalVisible) {
            document.body.classList.remove('modal-open');
            document.body.style.removeProperty('overflow');
            document.body.style.removeProperty('padding-right');
            document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
        }
    };

    const closeReceiptTypeModal = async () =>
        await closeModal(document.getElementById('ReplaceType'));

    const startReceiptFlow = async () => {
        if (receiptFlow?.active) return;

        if (fallbackObjectUrl) {
            URL.revokeObjectURL(fallbackObjectUrl);
            fallbackObjectUrl = '';
        }

        document.getElementById('yd-nd-receipt-fallback')?.remove();
        document.getElementById('yd-nd-receipt-bridge-toast')?.remove();

        receiptFlow = {
            active: true,
            stage: 'waiting-ok',
            requestStarted: false,
            a4Selected: false,
            claimId: '',
            downloadSuppressed: false,
            objectUrls: new Set(),
            target: null,
            uploadAllowed: false,
            verificationError: '',
            startedAt: Date.now()
        };

        silenceReceiptPopups();

        try {
            const receiptModal = await waitFor(() => {
                const modal = document.getElementById('genericErrorPopUp');
                const title = String(document.getElementById('errorTitle')?.textContent || '').trim().toLowerCase();
                const english = String(document.getElementById('errorEn')?.textContent || '').trim().toLowerCase();
                const arabic = String(document.getElementById('errorAr')?.textContent || '').trim();

                const receiptMessage =
                    english.includes('beneficiary has the right to view this invoice') ||
                    (english.includes('invoice') && arabic.includes('الفاتورة'));

                return isVisible(modal) && title === 'receipt' && receiptMessage ? modal : null;
            }, 20000, 60);

            if (!receiptFlow?.active) return;

            const okButton = receiptModal.querySelector('#errorOkBtn');

            if (!okButton) {
                throw new Error('The Receipt OK button was not found.');
            }

            receiptFlow.stage = 'waiting-a4';
            okButton.click();

            await closeModal(receiptModal);

            const a4Button = await waitFor(() => {
                const modal = document.getElementById('ReplaceType');
                const title = String(modal?.querySelector('.lablel_popup_title')?.textContent || '').trim().toLowerCase();

                if (!isVisible(modal) || title !== 'receipt type') return null;

                return [...modal.querySelectorAll('button[onclick]')].find(button =>
                    /PrintReceipt\(false\)/i.test(button.getAttribute('onclick') || '') &&
                    String(button.querySelector('text')?.textContent || button.textContent || '').trim().toLowerCase() === 'a4'
                ) || null;
            }, 15000, 60);

            if (!receiptFlow?.active) return;

            receiptFlow.stage = 'printing';
            receiptFlow.a4Selected = true;

            a4Button.click();

            await closeReceiptTypeModal();

            const started = await waitFor(
                () => receiptFlow?.requestStarted || !receiptFlow?.active,
                15000,
                80
            );

            if (receiptFlow?.active && !started) {
                throw new Error('The A4 selection did not start the Print Receipt request.');
            }

        } catch (error) {
            if (receiptFlow?.active && !receiptFlow.requestStarted) {
                await closeModal(document.getElementById('genericErrorPopUp'));
                await closeReceiptTypeModal();
                finishReceiptFlow();
                await toast(error.message || 'Receipt automation could not complete.', 'error');
            }
        }
    };

    const eventController = new AbortController();
    registerCleanup(() => eventController.abort());

    document.addEventListener('click', event => {
        if (!event.isTrusted) return;

        const trigger = event.target?.closest?.('#btnPrintReceipt');

        if (trigger) void startReceiptFlow();
    }, { capture: true, signal: eventController.signal });

    const Url = page.URL || URL;
    const originalCreateObjectURL = Url.createObjectURL;

    const patchedCreateObjectURL = function (object, ...args) {
        const value = originalCreateObjectURL.call(this, object, ...args);

        if (
            receiptFlow?.active &&
            receiptFlow.a4Selected &&
            receiptFlow.requestStarted &&
            object &&
            typeof object.size === 'number' &&
            object.size > 100
        ) {
            receiptFlow.objectUrls.add(String(value));
        }

        return value;
    };
    Url.createObjectURL = patchedCreateObjectURL;
    registerCleanup(() => {
        if (Url.createObjectURL === patchedCreateObjectURL) Url.createObjectURL = originalCreateObjectURL;
        if (fallbackObjectUrl) Url.revokeObjectURL(fallbackObjectUrl);
        document.getElementById('yd-nd-receipt-fallback')?.remove();
        document.getElementById('yd-nd-receipt-bridge-toast')?.remove();
    });

    const isReceiptDownload = anchor => {
        if (!receiptFlow?.active || !receiptFlow.a4Selected || !receiptFlow.requestStarted || !anchor) return false;
        if (anchor.closest?.('#yd-nd-receipt-fallback')) return false;

        const href = String(anchor.href || anchor.getAttribute('href') || '');
        const name = String(anchor.getAttribute('download') || '').toLowerCase();

        return href.startsWith('blob:') &&
            (receiptFlow.objectUrls.has(href) || /receipt.*\.pdf$/.test(name) || name === 'receipt.pdf');
    };

    document.addEventListener('click', event => {
        const anchor = event.target?.closest?.('a');

        if (!isReceiptDownload(anchor)) return;

        receiptFlow.downloadSuppressed = true;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
    }, { capture: true, signal: eventController.signal });

    const Anchor = page.HTMLAnchorElement;

    if (Anchor?.prototype) {
        const originalAnchorClick = Anchor.prototype.click;
        const patchedAnchorClick = function (...args) {
            if (isReceiptDownload(this)) {
                receiptFlow.downloadSuppressed = true;
                return;
            }

            return originalAnchorClick.apply(this, args);
        };
        Anchor.prototype.click = patchedAnchorClick;
        registerCleanup(() => {
            if (Anchor.prototype.click === patchedAnchorClick) Anchor.prototype.click = originalAnchorClick;
        });
    }

    const transferReceipt = async (blob, receiptInfo, disposition) => {
        if (!receiptFlow?.active || !receiptFlow.a4Selected || !receiptFlow.requestStarted) return false;
        if (activeTransfer) return false;

        activeTransfer = true;

        let transferId = '';
        let writtenChunks = 0;
        let targetToken = '';
        let statusKey = '';
        let filename = '';
        let uploadedToMini = false;

        try {
            const claimId = String(receiptInfo?.claimId || '');

            if (!/^\d{5,20}$/.test(claimId)) {
                throw new Error('The Print Receipt request did not contain a valid Claim ID.');
            }

            if (
                Object.prototype.toString.call(blob) !== '[object Blob]' ||
                blob.size < 100 ||
                blob.size > MAX_FILE_SIZE
            ) {
                throw new Error('The returned PDF is empty or exceeds the 5 MB limit.');
            }

            if (await blob.slice(0, 5).text() !== '%PDF-') {
                throw new Error('The Print Receipt response is not a valid PDF.');
            }

            filename = getFilename(disposition) || `${claimId}_Receipt.pdf`;

            if (!filename.toLowerCase().endsWith('.pdf') || !filename.startsWith(claimId)) {
                throw new Error('The PDF filename does not match the Print Receipt Claim ID.');
            }

            if (RUNTIME_ENVIRONMENT !== 'PRODUCTION') {
                await showFallbackDownload(blob, filename);
                await toast(
                    RUNTIME_ENVIRONMENT === 'DEVELOPMENT'
                        ? 'Development mode: automatic MiniScreens upload is blocked. Download the A4 receipt for manual review.'
                        : 'Automatic MiniScreens upload is blocked because the runtime environment could not be verified. Download the A4 receipt manually.',
                    'error'
                );
                finishReceiptFlow();
                return false;
            }

            const targets = await getActiveTargets();

            if (!targets.length) {
                throw new Error('No active MiniScreens approval task is open.');
            }

            const identity = getNiceDeerIdentity();
            const matchingTargets = targets.filter(item =>
                item.value?.tabId && verifyPatientIdentity(item.value, identity)
            );

            if (!matchingTargets.length) {
                throw new Error('No active MiniScreens task matches the current payer and card number.');
            }

            if (matchingTargets.length !== 1) {
                throw new Error('More than one MiniScreens task matches the current payer and card number. Keep only the intended task open.');
            }

            const target = matchingTargets[0].value;

            if (!target?.tabId) {
                throw new Error('The matching MiniScreens task identity is incomplete.');
            }

            receiptFlow.target = target;
            receiptFlow.uploadAllowed = true;
            targetToken = String(target.tabId || '');

            if (
                !targetToken ||
                new URL(target.url).origin !== 'https://mini-screens.yodawy.com' ||
                !String(target.url).includes(`/approval-task-view/${target.taskId}`)
            ) {
                throw new Error('The registered MiniScreens destination is invalid.');
            }

            const currentIdentity = getNiceDeerIdentity();

            if (!verifyPatientIdentity(target, currentIdentity)) {
                throw new Error('NiceDeer patient identity changed before upload.');
            }

            if (receiptFlow?.claimId && receiptFlow.claimId !== claimId) {
                throw new Error('The Print Receipt Claim ID does not match the active transfer.');
            }

            transferId = randomId();

            const payloadKey = `${PAYLOAD_PREFIX}${targetToken}`;
            const existing = await gmGet(payloadKey);

            if (existing) {
                const existingClaim = await gmGet(`${CLAIM_PREFIX}${existing.transferId}`);
                const existingStatus = await gmGet(`${STATUS_PREFIX}${existing.transferId}`);
                const stalePage = String(existing.targetPageInstanceId || '') !== String(target.pageInstanceId || '');
                const expired = Date.now() - Number(existing.createdAt || 0) >= TRANSFER_TTL;
                const previousUploaded = Boolean(existingClaim?.uploaded || existingStatus?.uploaded);

                if (previousUploaded || ['uploaded', 'partial', 'success'].includes(existingStatus?.status)) {
                    uploadedToMini = true;
                    throw new Error('This receipt was already uploaded or partially uploaded to MiniScreens. Check the existing attachment and ssNumber before printing it again.');
                }

                if (existingClaim?.state === 'claimed' && !stalePage && !expired) {
                    throw new Error('A receipt upload is already being processed for this MiniScreens task. Check the task before retrying.');
                }

                await cleanupPayload(targetToken, existing).catch(() => {});
                await gmDelete(`${STATUS_PREFIX}${existing.transferId}`).catch(() => {});
                await gmDelete(`${CLAIM_PREFIX}${existing.transferId}`).catch(() => {});
            }

            const base64 = await blobToBase64(blob);
            const chunks = [];

            for (let index = 0; index < base64.length; index += CHUNK_SIZE) {
                chunks.push(base64.slice(index, index + CHUNK_SIZE));
            }

            for (let index = 0; index < chunks.length; index++) {
                await gmSet(`${CHUNK_PREFIX}${transferId}:${index}`, chunks[index]);
                writtenChunks++;
            }

            statusKey = `${STATUS_PREFIX}${transferId}`;

            const meta = {
                transferId,
                targetToken,
                targetPageInstanceId: String(target.pageInstanceId || ''),
                taskId: String(target.taskId),
                prescriptionId: String(target.prescriptionId || ''),
                payer: String(target.payer || ''),
                reference: String(target.reference || ''),
                partnerCard: String(target.partnerCard || ''),
                patientCard: String(currentIdentity.cardNo || ''),
                claimId,
                filename,
                size: blob.size,
                mimeType: 'application/pdf',
                chunks: chunks.length,
                createdAt: Date.now()
            };

            await gmSet(statusKey, {
                transferId,
                status: 'pending',
                updatedAt: Date.now()
            });

            await gmSet(payloadKey, meta);

            await toast(`Receipt captured: ${filename}
Claim ID: ${claimId}
Waiting for MiniScreens task confirmation...`);

            const status = await waitFor(async () => {
                const value = await gmGet(statusKey);

                if (value?.transferId === transferId && !['pending', 'uploaded'].includes(value.status)) {
                    return value;
                }

                const currentTargets = await getActiveTargets();
                const currentTarget = currentTargets.find(item =>
                    String(item.value?.tabId || '') === targetToken &&
                    String(item.value?.pageInstanceId || '') === String(target.pageInstanceId)
                );

                if (!currentTarget) {
                    return {
                        transferId,
                        status: 'reloaded',
                        message: 'MiniScreens reloaded during the transfer. Automatic retry was stopped to prevent a duplicate receipt.'
                    };
                }

                return null;
            }, RESPONSE_TIMEOUT, 500).catch(() => null);

            if (!status) {
                const lastStatus = await gmGet(statusKey);

                if (lastStatus?.uploaded || ['uploaded', 'partial', 'success'].includes(lastStatus?.status)) {
                    uploadedToMini = true;

                    await toast(
                        `PDF is already uploaded to MiniScreens.\nClaim ID: ${claimId}\nCheck ssNumber on task ${target.taskId} before retrying.`,
                        'error'
                    );

                    await gmDelete(statusKey).catch(() => {});
                    finishReceiptFlow();
                    return false;
                }

                throw new Error(`Receipt was sent to MiniScreens task ${target.taskId}, but upload confirmation was not received. Check the task before retrying.`);
            }

            if (status.status === 'reloaded') {
                uploadedToMini = true;

                await toast(
                    `${status.message}\nCheck the MiniScreens attachment before printing again.`,
                    'error'
                );

                finishReceiptFlow();
                return false;
            }

            if (status.status === 'partial' || (status.uploaded && status.status !== 'success')) {
                uploadedToMini = true;

                await toast(
                    `PDF uploaded successfully, but ssNumber was not confirmed.\nClaim ID: ${claimId}\nMiniScreens task: ${target.taskId}\n${status.message || 'Enter the Claim ID in the new attachment row.'}`,
                    'error'
                );

                await gmDelete(statusKey).catch(() => {});
                finishReceiptFlow();
                return false;
            }

            if (status.status !== 'success') {
                throw new Error(status.message || 'MiniScreens upload failed.');
            }

            uploadedToMini = true;

            await toast(
                `Receipt uploaded successfully.\nClaim ID: ${claimId}\nMiniScreens task: ${target.taskId}`,
                'success'
            );

            await gmDelete(statusKey);
            finishReceiptFlow();
            return true;

        } catch (error) {
            const lastStatus = statusKey
                ? await gmGet(statusKey).catch(() => null)
                : null;

            uploadedToMini = uploadedToMini ||
                Boolean(lastStatus?.uploaded) ||
                ['uploaded', 'partial', 'success'].includes(lastStatus?.status);

            await toast(
                uploadedToMini
                    ? `PDF was uploaded to MiniScreens. Check ssNumber before retrying.\n${error.message || ''}`
                    : error.message || 'Unable to transfer provider receipt.',
                'error'
            );

            if (statusKey) {
                await gmDelete(statusKey).catch(() => {});
            }

            if (transferId && writtenChunks) {
                const tasks = [];

                for (let index = 0; index < writtenChunks; index++) {
                    tasks.push(gmDelete(`${CHUNK_PREFIX}${transferId}:${index}`));
                }

                await Promise.all(tasks).catch(() => {});

                if (targetToken) {
                    await gmDelete(`${PAYLOAD_PREFIX}${targetToken}`).catch(() => {});
                }
            }

            if (!uploadedToMini && Object.prototype.toString.call(blob) === '[object Blob]') {
                await showFallbackDownload(
                    blob,
                    filename || `${receiptInfo?.claimId || 'Receipt'}_Receipt.pdf`
                );
            }

            finishReceiptFlow();
            return false;

        } finally {
            activeTransfer = false;
        }
    };

    const XHR = page.XMLHttpRequest;

    if (!XHR?.prototype) return;

    const xhrMeta = new WeakMap();
    const originalOpen = XHR.prototype.open;
    const originalSend = XHR.prototype.send;

    const patchedOpen = function (method, url, ...args) {
        try {
            xhrMeta.set(this, {
                method: String(method || '').toUpperCase(),
                url: new URL(url, location.href).href
            });
        } catch {
            xhrMeta.delete(this);
        }

        return originalOpen.call(this, method, url, ...args);
    };

    XHR.prototype.open = patchedOpen;
    const patchedSend = function (body) {
        const meta = xhrMeta.get(this);

        if (
            receiptFlow?.active &&
            receiptFlow.a4Selected &&
            meta &&
            meta.method === 'POST' &&
            isReceiptUrl(meta.url) &&
            !capturedRequests.has(this)
        ) {
            const receiptInfo = getReceiptInfo(body);

            if (receiptInfo) {
                capturedRequests.add(this);

                if (receiptFlow?.active) {
                    receiptFlow.requestStarted = true;
                    receiptFlow.claimId = String(receiptInfo.claimId || '');
                }

                this.addEventListener('load', () => {
                    try {
                        if (this.status !== 200) {
                            if (receiptFlow?.active) {
                                void toast(`Print Receipt failed with HTTP ${this.status}.`, 'error');
                            }

                            return;
                        }

                        const contentType = String(this.getResponseHeader('content-type') || '').toLowerCase();

                        if (!contentType.includes('application/pdf')) return;

                        const response = this.response;

                        const blob = Object.prototype.toString.call(response) === '[object Blob]'
                            ? response
                            : null;

                        if (!blob) {
                            return void toast(
                                'Print Receipt was returned, but the PDF response was not available as a Blob.',
                                'error'
                            );
                        }

                        const disposition = this.getResponseHeader('content-disposition') || '';

                        void transferReceipt(blob, receiptInfo, disposition);

                    } catch {
                        void toast('Unable to capture the Print Receipt response.', 'error');
                    }
                }, { once: true });
            }
        }

        return originalSend.call(this, body);
    };
    XHR.prototype.send = patchedSend;
    registerCleanup(() => {
        if (XHR.prototype.open === patchedOpen) XHR.prototype.open = originalOpen;
        if (XHR.prototype.send === patchedSend) XHR.prototype.send = originalSend;
    });
})();