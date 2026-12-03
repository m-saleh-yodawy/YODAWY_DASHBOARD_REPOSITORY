// @name         Multi Provider Approval
// @version      1
// @author       Mohamed Saleh
// @description  Run payer-specific approval workflows from Mini Screens, NiceDeer and NextCare PULSE.
// @match        https://mini-screens.yodawy.com/approval-task-view/*
// @match        https://nicedeer.net/*
// @match        https://pulse-egp.nextcarehealth.com/*

(function (PAGE) {
    'use strict';
    const TOOL_ID = 'TOOL-023';
    const registry = PAGE.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID]) return;
    const STORE = PAGE.YODAWY_SHARED_STORE;
    if (!STORE || typeof STORE.get !== 'function' || typeof STORE.set !== 'function' || typeof STORE.remove !== 'function') throw new Error('Approval shared storage is unavailable.');
    const GM_getValue = async (key, fallback = null) => await STORE.get(String(key), fallback);
    const GM_setValue = async (key, value) => await STORE.set(String(key), value);
    const GM_deleteValue = async key => await STORE.remove(String(key));
    let destroyed = false;
    let observer = null;
    const pulsePatches = [];
    const instance = {
        supportsPause: false,
        destroy: async () => {
            if (destroyed) return true;
            destroyed = true;
            observer?.disconnect();
            for (const patch of pulsePatches.splice(0)) if (PAGE[patch.name] === patch.wrapped) PAGE[patch.name] = patch.original;
            const toastNode = PAGE.document.getElementById('yd-provider-approval-toast');
            if (toastNode?._ydTimer) PAGE.clearTimeout(toastNode._ydTimer);
            toastNode?.remove();
            PAGE.document.getElementById('yd-open-provider-approval-wrap')?.remove();
            PAGE.document.getElementById('yd-provider-login-style')?.remove();
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    };
    registry[TOOL_ID] = instance;
    (async () => {
const page = PAGE;
    const KEY_PREFIX = 'yd_provider_approval_pending_v3:';
    const AUTH_PREFIX = 'yd_provider_pulse_auth_v3:';
    const TAB_PREFIX = 'YD_PROVIDER_';
    const NICE_DEER = 'https://nicedeer.net';
    const PULSE = 'https://pulse-egp.nextcarehealth.com';
    const LOGIN = `${NICE_DEER}/Account/Login`;
    const SWITCH_DOMAIN = `${NICE_DEER}/Account/SwitchDomain?UserDefaultDomain=6`;
    const NICE_SEARCH = `${NICE_DEER}/Apps/NewPharmacy/Beneficiary/Search`;
    const PULSE_LOGIN = `${PULSE}/Login2.aspx?ReturnUrl=%2F`;
    const IS_MINI = location.hostname === 'mini-screens.yodawy.com';
    const IS_NICE_DEER = location.hostname === 'nicedeer.net';
    const IS_PULSE = location.hostname === 'pulse-egp.nextcarehealth.com';
    const SESSION_STORAGE_KEY = 'yd_provider_approval_session_v3';
    const STANDALONE_LOGIN_ATTEMPT_KEY = 'yd_nicedeer_standalone_login_attempt_v1';

    const getSessionId = () => {
        if (IS_MINI) return '';
        const queryId = new URLSearchParams(location.search).get('yd_session') || '';
        if (/^[a-z0-9-]{8,60}$/i.test(queryId)) {
            try { page.sessionStorage.setItem(SESSION_STORAGE_KEY, queryId); } catch {}
            return queryId;
        }
        try {
            const storedId = page.sessionStorage.getItem(SESSION_STORAGE_KEY) || '';
            if (/^[a-z0-9-]{8,60}$/i.test(storedId)) return storedId;
        } catch {}
        return String(page.name || '').match(/^YD_PROVIDER_([a-z0-9-]+)$/i)?.[1] || '';
    };

    const SESSION_ID = getSessionId();
    const path = location.pathname.toLowerCase();
    const isLogin = path.includes('/account/login') || path.includes('/login2.aspx');
    const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
    const normalizeDigits = value => String(value || '').replace(/\D/g, '');
    const normalizeCard = value => String(value || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const NICE_DEER_PAYERS = Object.freeze({
        misrhealthcare: Object.freeze({ id: '8', name: 'Misr Healthcare' }),
        egycare: Object.freeze({ id: '2', name: 'EGYCare' })
    });
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const storageKey = id => `${KEY_PREFIX}${id}`;
    const authKey = batchId => `${AUTH_PREFIX}${batchId}`;

    const gmGet = async (id = SESSION_ID) => id ? await GM_getValue(storageKey(id), null) : null;

    const gmSet = async (value, id = SESSION_ID) => {
        if (!id) throw new Error('Approval session identity is missing.');
        await GM_setValue(storageKey(id), value);
    };

    const gmDelete = async (id = SESSION_ID) => id ? await GM_deleteValue(storageKey(id)) : null;
    const randomId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

    const ready = async () => {
        if (document.readyState !== 'loading') return;
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    };

    const waitFor = async (fn, timeout = 30000, interval = 250) => {
        const end = Date.now() + timeout;
        while (!destroyed && Date.now() < end) {
            const value = await fn();
            if (value) return value;
            await delay(interval);
        }
        throw new Error(destroyed ? 'Approval tool stopped.' : 'The required page element did not become available.');
    };

    const toast = async (message, type = 'info') => {
        await ready();
        if (!document.body) return;
        let node = document.getElementById('yd-provider-approval-toast');
        if (!node) {
            node = document.createElement('div');
            node.id = 'yd-provider-approval-toast';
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
        node._ydTimer = setTimeout(() => node.style.display = 'none', 12000);
    };

    const updatePending = async changes => {
        const current = await gmGet();
        if (!current) return null;
        const next = { ...current, ...changes, updatedAt: Date.now() };
        await gmSet(next);
        return next;
    };

    const setValue = async (input, value) => {
        if (!input) throw new Error('A required input field was not found.');
        const constructor = input instanceof page.HTMLSelectElement
            ? page.HTMLSelectElement
            : input instanceof page.HTMLTextAreaElement
                ? page.HTMLTextAreaElement
                : page.HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(constructor.prototype, 'value')?.set;
        if (setter) setter.call(input, String(value ?? ''));
        else input.value = String(value ?? '');
        input.dispatchEvent(new page.Event('input', { bubbles: true }));
        input.dispatchEvent(new page.Event('change', { bubbles: true }));
    };

    const prepareProviderLogin = async provider => {
        const cloud = await waitFor(() => page.YODAWY_CLOUD_CONTEXT?.request, 20000, 250).catch(() => null);
        if (typeof cloud !== 'function') throw new Error('YODAWY Dashboard secure session is unavailable. Sign in to the Dashboard and try again.');
        const response = await cloud('/api/dashboard/insurance-passwords/retrieve', { method: 'POST', body: { provider } });
        if (response?.success !== true || !response.credentials?.username || !response.credentials?.password) throw new Error('No saved ' + provider.replaceAll('_', ' ') + ' credentials. Add them in Dashboard > Sites Passwords or sign in manually.');
        const loginStyle = page.document.getElementById('yd-provider-login-style');
        if (loginStyle) loginStyle.disabled = true;
        const visible = input => Boolean(input && !input.disabled && input.getClientRects().length && page.getComputedStyle(input).visibility !== 'hidden');
        const passwordFields = [...document.querySelectorAll('input[type="password"]')].filter(visible);
        if (passwordFields.length !== 1) throw new Error('The provider login form could not be identified safely. Sign in manually.');
        const passwordInput = passwordFields[0];
        const form = passwordInput.closest('form') || document;
        const inputs = [...form.querySelectorAll('input')].filter(visible);
        const usernameFields = inputs.filter(input => {
            if (input === passwordInput) return false;
            if (!['text', 'email', 'tel'].includes(String(input.type || 'text').toLowerCase())) return false;
            const key = [input.name, input.id, input.placeholder, input.autocomplete].join(' ').toLowerCase();
            return !/captcha|otp|verification|security.?code|two.?factor|token|search|remember/.test(key);
        });
        const preferred = usernameFields.filter(input => /user(name)?|login|email|account/.test([input.name, input.id, input.placeholder, input.autocomplete].join(' ').toLowerCase()));
        const usernameInput = preferred.length === 1 ? preferred[0] : usernameFields.length === 1 ? usernameFields[0] : null;
        if (!usernameInput) throw new Error('The provider username field could not be identified safely. Sign in manually.');
        const challengeRequired = inputs.some(input => {
            if (input === usernameInput || input === passwordInput) return false;
            const key = [input.name, input.id, input.placeholder, input.autocomplete].join(' ').toLowerCase();
            return /captcha|otp|verification|security.?code|two.?factor|auth.?code/.test(key);
        }) || Boolean(form.querySelector('iframe[src*="captcha"],.g-recaptcha,.h-captcha'));
        await setValue(usernameInput, response.credentials.username);
        await setValue(passwordInput, response.credentials.password);
        response.credentials.password = '';
        const submitButton = [...form.querySelectorAll('button[type="submit"],input[type="submit"]')].find(visible) ||
            [...form.querySelectorAll('button,input[type="button"]')].find(element => visible(element) && /^(log\s*in|login|sign\s*in|دخول)$/i.test(String(element.textContent || element.value || '').trim()));
        if (loginStyle) loginStyle.disabled = false;
        return { submitButton: challengeRequired ? null : submitButton || null, challengeRequired };
    };
    const getMiniRoot = () => {
        const root = document.querySelector('div.flex.flex-col.px-4.py-4');
        if (!root) throw new Error('Mini Screens approval details were not found.');
        return root;
    };

    const getMiniLabel = (label, root = getMiniRoot()) => {
        const key = normalize(label);
        return [...root.querySelectorAll('span.text-gray-600')]
            .find(node => normalize(node.textContent).replace(/:$/, '') === key) || null;
    };

    const getMiniValue = (label, root = getMiniRoot()) => {
        const labelNode = getMiniLabel(label, root);
        const row = labelNode?.closest('div.flex');
        if (!row) return '';
        const valueNode = [...row.querySelectorAll('span')]
            .find(node => node !== labelNode && normalize(node.textContent) !== normalize(label) && node.textContent.trim());
        return String(valueNode?.textContent || '').trim().replace(/\s+/g, ' ');
    };

    const getMiniVCNs = (root = getMiniRoot()) => {
        const values = [];
        const seen = new Set();
        const add = value => {
            const normalized = normalizeCard(value);
            if (normalized.length >= 5 && normalized.length <= 14 && !seen.has(normalized)) {
                seen.add(normalized);
                values.push(normalized);
            }
        };
        const labels = [...root.querySelectorAll('span.text-gray-600')];
        const keyLabels = labels.filter(node => /^prescriptionkey\d*$/.test(normalize(node.textContent).replace(/:$/, '')));
        const keyRank = node => Number(normalize(node.textContent).replace(/:$/, '').match(/^prescriptionkey(\d*)$/)?.[1] || 1);
        const otherLabels = labels.filter(node => /^(?:(?:other|additional)(?:vcn|vsn|pks?)s?|(?:vcn|vsn)(?:number)?\d*)$/.test(normalize(node.textContent).replace(/:$/, '')));
        const orderedLabels = [...keyLabels.sort((a, b) => keyRank(a) - keyRank(b)), ...otherLabels];
        for (const label of orderedLabels) {
            const row = label.closest('div.flex') || label.parentElement;
            if (!row) continue;
            const rowText = String(row.textContent || '').replace(label.textContent, ' ');
            for (const match of rowText.match(/[A-Z0-9][A-Z0-9-]{4,13}/gi) || []) add(match);
        }
        for (const input of root.querySelectorAll('input,textarea')) {
            const key = normalize([input.id, input.name, input.getAttribute('aria-label')].join(' '));
            if (/vcn|vsn|prescriptionkey/.test(key)) add(input.value);
        }
        return values;
    };

    const getPrescriptionKeys = (root = getMiniRoot()) => {
        const labels = [...root.querySelectorAll('span.text-gray-600')];
        const keyLabels = labels.filter(node => /^prescriptionkey\d*$/.test(normalize(node.textContent).replace(/:$/, '')));
        const orderedLabels = keyLabels.sort((a, b) => {
            const rank = node => {
                const value = normalize(node.textContent).replace(/:$/, '');
                return value === 'prescriptionkey' ? 0 : value === 'prescriptionkey2' ? 1 : 2;
            };
            return rank(a) - rank(b);
        });
        const sources = [];
        for (const label of orderedLabels) {
            const row = label.closest('div.flex');
            if (!row) continue;
            sources.push(row.textContent || '');
        }
        const otherLabel = labels.find(node => normalize(node.textContent).replace(/:$/, '') === 'otherpks');
        const otherRow = otherLabel?.closest('div.flex');
        if (otherRow) sources.push(otherRow.textContent || '');
        const matches = sources.flatMap(value => value.match(/\bP[0-9][A-Z0-9-]{3,38}\b/gi) || []);
        return [...new Set(matches.map(value => value.toUpperCase()))];
    };

    const getTaskData = () => {
        const root = getMiniRoot();
        const payer = getMiniValue('Payer', root);
        const secReference = getMiniValue('Sec. Reference', root);
        if (!payer) throw new Error('Payer was not found in Mini Screens.');
        if (normalize(payer).includes('nextcare')) {
            const normalizedCard = normalizeCard(secReference);
            if (!/^[A-Z0-9 -]{8,32}$/i.test(secReference) || normalizedCard.length < 8 || normalizedCard.length > 24) throw new Error('A valid Sec. Reference is required for NextCare PULSE.');
            const prescriptionKeys = getPrescriptionKeys(root);
            if (!prescriptionKeys.length) throw new Error('No valid Prescription Keys were found in Mini Screens.');
            return {
                provider: 'nextcare',
                payer,
                cardNumber: secReference,
                prescriptionKeys,
                batchId: randomId(),
                createdAt: Date.now(),
                updatedAt: Date.now(),
                stage: 'start'
            };
        }
        const payerConfig = NICE_DEER_PAYERS[normalize(payer)];
        if (!payerConfig) throw new Error('NiceDeer automation currently supports Misr Health Care and EGY CARE only.');
        const vcns = getMiniVCNs(root);
        const reference = ['Reference', 'Partner Card', 'Sec. Reference']
            .map(label => normalizeDigits(getMiniValue(label, root)))
            .find(value => /^\d{5,20}$/.test(value)) || '';
        if (!vcns.length && !reference) throw new Error('No VCN or valid patient Reference was found in Mini Screens.');
        return {
            provider: 'nicedeer',
            payer,
            payerId: payerConfig.id,
            payerName: payerConfig.name,
            reference,
            vcns,
            authBatchId: randomId(),
            createdAt: Date.now(),
            updatedAt: Date.now(),
            stage: 'start'
        };
    };

    const formatCard = value => {
        const raw = normalizeCard(value);
        return raw.match(/.{1,4}/g)?.join('-') || raw;
    };

    const getNiceDeerSearchResultCard = () => {
        const label = [...document.querySelectorAll('.ColumnToRowTablet > label')]
            .find(node => normalize(node.textContent).replace(/:$/, '') === 'cardno');
        return normalizeDigits(label?.parentElement?.querySelector('label.NDClaimIDResult')?.textContent);
    };

    const getNiceDeerSearchError = () => {
        const selectors = '.sweet-alert.visible p, .sweet-alert.visible h2, .swal2-container.swal2-shown .swal2-html-container, .toast-message, .toast-body, .alert-danger, .validation-summary-errors';
        return [...document.querySelectorAll(selectors)]
            .filter(node => node.offsetParent !== null)
            .map(node => String(node.textContent || '').trim().replace(/\s+/g, ' '))
            .find(value => value.length > 2) || '';
    };

    const runNiceDeer = async () => {
        if (destroyed) return;
        if (isLogin && document.documentElement && !document.documentElement.querySelector('#yd-provider-login-style')) {
            const style = document.createElement('style');
            style.id = 'yd-provider-login-style';
            style.textContent = 'html{visibility:hidden!important}';
            document.documentElement.appendChild(style);
        }
        const pending = await gmGet();
        if (!pending || pending.provider !== 'nicedeer') {
            if (!isLogin) {
                try { page.sessionStorage.removeItem(STANDALONE_LOGIN_ATTEMPT_KEY); } catch {}
                document.getElementById('yd-provider-login-style')?.remove();
                return;
            }
            let attemptedAt = 0;
            try { attemptedAt = Number(page.sessionStorage.getItem(STANDALONE_LOGIN_ATTEMPT_KEY) || 0); } catch {}
            if (attemptedAt && Date.now() - attemptedAt < 10 * 60 * 1000) {
                document.getElementById('yd-provider-login-style')?.remove();
                return;
            }
            try {
                await ready();
                const login = await prepareProviderLogin('NICE_DEER');
                try { page.sessionStorage.setItem(STANDALONE_LOGIN_ATTEMPT_KEY, String(Date.now())); } catch {}
                document.getElementById('yd-provider-login-style')?.remove();
                if (login.submitButton) {
                    login.submitButton.click();
                    await toast('Using saved NiceDeer credentials from Dashboard. Waiting for the provider session...');
                } else {
                    await toast('NiceDeer credentials were filled. Complete the verification or login step manually.');
                }
            } catch (error) {
                document.getElementById('yd-provider-login-style')?.remove();
                await toast(error.message || 'Unable to load NiceDeer credentials. Sign in manually.', 'error');
            }
            return;
        }
        if (Date.now() - Number(pending.createdAt || 0) > 15 * 60 * 1000) {
            await gmDelete();
            document.getElementById('yd-provider-login-style')?.remove();
            await toast('Request expired. Return to Mini Screens and try again.', 'error');
            return;
        }
        if (isLogin) {
            if (pending.stage === 'start') {
                await updatePending({ stage: 'checking_login' });
                location.replace(SWITCH_DOMAIN);
                return;
            }
            if (['submitting_login', 'manual_login'].includes(pending.stage)) {
                document.getElementById('yd-provider-login-style')?.remove();
                await toast(pending.stage === 'manual_login' ? 'Dashboard credentials were filled. Complete the provider verification step manually.' : 'Automatic sign-in was attempted. Complete the NiceDeer login manually if the page remains here.');
                return;
            }
            const batchId = String(pending.authBatchId || SESSION_ID);
            if (Number(pending.vcnIndex || 1) > 1) {
                const signal = await waitFor(async () => {
                    const value = await GM_getValue(authKey(batchId), null);
                    return value?.authenticated && Number(value.updatedAt || 0) >= Number(pending.createdAt || 0) ? value : null;
                }, 15 * 60 * 1000, 1000).catch(() => null);
                if (signal) {
                    location.replace(NICE_SEARCH);
                    return;
                }
                document.getElementById('yd-provider-login-style')?.remove();
                await toast('Waiting for the first NiceDeer tab to sign in. Complete login in that tab; this VCN search will continue automatically.');
                return;
            }
            try {
                const login = await prepareProviderLogin('NICE_DEER');
                await updatePending({ stage: login.submitButton ? 'submitting_login' : 'manual_login', loginAttemptedAt: Date.now() });
                await GM_setValue(authKey(batchId), { loginStarted: true, updatedAt: Date.now() });
                document.getElementById('yd-provider-login-style')?.remove();
                if (login.submitButton) {
                    login.submitButton.click();
                    await toast('Using the saved NiceDeer credentials from Dashboard. Waiting for the provider session...');
                } else {
                    await toast('NiceDeer credentials were filled. Complete the verification or login step manually.');
                }
            } catch (error) {
                await updatePending({ stage: 'manual_login' });
                await GM_setValue(authKey(batchId), { loginRequired: true, updatedAt: Date.now() });
                document.getElementById('yd-provider-login-style')?.remove();
                await toast(error.message || 'Unable to load NiceDeer credentials. Sign in manually.', 'error');
            }
            return;
        }
        if (['checking_login', 'submitting_login', 'manual_login'].includes(pending.stage)) {
            await GM_setValue(authKey(String(pending.authBatchId || SESSION_ID)), { authenticated: true, updatedAt: Date.now() });
        }
        if (['checking_login', 'submitting_login', 'manual_login'].includes(pending.stage) && !path.includes('/claim/openclaim') && !path.includes('/beneficiary/search')) {
            await updatePending({ stage: 'opening_search' });
            location.replace(NICE_SEARCH);
            return;
        }
        if (path.includes('/claim/openclaim') || !path.includes('/beneficiary/search')) return;
        await ready();
        try {
            if (pending.stage === 'submitted') {
                const expected = pending.vcn ? '' : normalizeDigits(pending.reference);
                const result = await waitFor(() => {
                    const actual = getNiceDeerSearchResultCard();
                    if (actual) return { card: actual };
                    const error = getNiceDeerSearchError();
                    return error ? { error } : null;
                }, 25000, 300).catch(() => null);
                await gmDelete();
                if (result?.error) throw new Error(`NiceDeer rejected ${pending.vcn ? 'VCN ' + pending.vcn : 'Reference ' + pending.reference}: ${result.error}`);
                if (!result?.card) throw new Error('Search completed, but no beneficiary Card Number or provider result was detected.');
                if (!pending.vcn && expected && result.card !== expected) throw new Error(`The returned Card Number ${result.card} does not match Mini Screens Reference ${expected}. The page was left unchanged.`);
                await toast(`Patient found successfully using ${pending.vcn ? 'VCN ' + pending.vcn : 'Reference ' + pending.reference}.\nPayer: ${pending.payerName || pending.payer}\nReturned Card No: ${result.card}\n\nVerify the beneficiary details and select the required Pre-Approval manually.`, 'success');
                return;
            }
            const form = document.querySelector('#searchForm');
            const payerSelect = form?.querySelector('#payerId[name="PayerId"]');
            const searchCode = form?.querySelector('#SearchCode[name="SearchCode"]');
            const beneficiaryId = form?.querySelector('#BeneficiaryId[name="BeneficiaryId"]');
            const vcn = form?.querySelector('#VCN[name="VCN"]');
            if (!form || !payerSelect || !searchCode) throw new Error('Original NiceDeer search form was not found.');
            const payerOption = await waitFor(() => [...payerSelect.options].find(option => option.value === String(pending.payerId)), 15000, 250).catch(() => null);
            if (!payerOption || normalize(payerOption.textContent) !== normalize(pending.payerName)) throw new Error(`NiceDeer Payer ID ${pending.payerId} does not match ${pending.payerName || pending.payer}.`);
            await setValue(payerSelect, pending.payerId);
            if (payerSelect.value !== String(pending.payerId)) throw new Error('NiceDeer Payer selection could not be applied.');
            if (beneficiaryId) await setValue(beneficiaryId, '');
            if (pending.vcn) {
                if (!vcn) throw new Error('NiceDeer VCN field was not found.');
                await setValue(searchCode, '');
                await setValue(vcn, pending.vcn);
            } else {
                if (!pending.reference) throw new Error('No valid Mini Screens Reference is available for NiceDeer search.');
                if (vcn) await setValue(vcn, '');
                await setValue(searchCode, pending.reference);
            }
            form.method = 'post';
            form.action = NICE_SEARCH;
            await updatePending({ stage: 'submitted', searchMode: pending.vcn ? 'vcn' : 'reference' });
            await toast(pending.vcn
                ? `Searching ${payerOption.textContent.trim()} | VCN: ${pending.vcn}`
                : `Searching ${payerOption.textContent.trim()} | Reference: ${pending.reference}`);
            HTMLFormElement.prototype.submit.call(form);
        } catch (error) {
            if (destroyed) return;
            await gmDelete();
            document.getElementById('yd-provider-login-style')?.remove();
            await toast(error.message || 'Unable to open beneficiary search.', 'error');
        }
    };

    const installPulseGuards = async pending => {
        const expected = normalizeCard(pending.cardNumber);
        await waitFor(() => typeof page.CheckEligibility_CallBack === 'function' && typeof page.selectBenefFromGrid === 'function');
        const originalCallback = page.CheckEligibility_CallBack;
        if (!originalCallback.__ydGuarded) {
            const guardedCallback = async function (response) {
                const rows = response?.value?.Tables?.[0]?.Rows;
                const cardRows = Array.isArray(rows) ? rows.filter(row => row?.CARDNO) : [];
                if (!cardRows.length) return originalCallback.apply(this, arguments);
                const exactRows = cardRows.filter(row => normalizeCard(row.CARDNO) === expected);
                if (!exactRows.length) {
                    await toast('PULSE returned a different Card Number. Automatic patient selection was blocked.', 'error');
                    await updatePending({ stage: 'card_mismatch' });
                    return;
                }
                if (cardRows.length === 1 && exactRows.length === 1) {
                    await updatePending({ stage: 'patient_verified' });
                    return originalCallback.apply(this, arguments);
                }
                if (cardRows.length > 1) {
                    await updatePending({ stage: 'multiple_matches' });
                    return originalCallback.apply(this, arguments);
                }
                await updatePending({ stage: 'patient_verified' });
                return originalCallback.apply(this, arguments);
            };
            guardedCallback.__ydGuarded = true;
            pulsePatches.push({ name: 'CheckEligibility_CallBack', original: originalCallback, wrapped: guardedCallback });
            page.CheckEligibility_CallBack = guardedCallback;
        }
        const originalSelect = page.selectBenefFromGrid;
        if (!originalSelect.__ydGuarded) {
            const guardedSelect = async function (row) {
                if (normalizeCard(row?.CARDNO) !== expected) {
                    await toast('This result does not match the Mini Screens Card Number. Selection was blocked.', 'error');
                    return;
                }
                await updatePending({ stage: 'patient_verified' });
                return originalSelect.apply(this, arguments);
            };
            guardedSelect.__ydGuarded = true;
            pulsePatches.push({ name: 'selectBenefFromGrid', original: originalSelect, wrapped: guardedSelect });
            page.selectBenefFromGrid = guardedSelect;
        }
        const originalGrid = page.fillGridMultipleBenef;
        if (typeof originalGrid === 'function' && !originalGrid.__ydGuarded) {
            const guardedGrid = function (rows) {
                const exactRows = (Array.isArray(rows) ? rows : []).filter(row => normalizeCard(row?.CARDNO) === expected);
                if (!exactRows.length) {
                    void toast('No PULSE search result matches the Mini Screens Card Number.', 'error');
                    return;
                }
                return originalGrid.call(this, exactRows);
            };
            guardedGrid.__ydGuarded = true;
            pulsePatches.push({ name: 'fillGridMultipleBenef', original: originalGrid, wrapped: guardedGrid });
            page.fillGridMultipleBenef = guardedGrid;
        }
    };

    const loadPulsePrescription = async pending => {
        const cardInput = await waitFor(() => document.getElementById('ctl00_ContentPlaceHolderBody_cardNumber'));
        const prescriptionInput = await waitFor(() => document.getElementById('ctl00_ContentPlaceHolderBody_txtPrescriptionNumber'));
        const beneficiaryInput = document.getElementById('ctl00_ContentPlaceHolderBody_hfBeneficiaryID');
        const expectedCard = normalizeCard(pending.cardNumber);
        const actualCard = normalizeCard(cardInput.value);
        const beneficiaryId = String(beneficiaryInput?.value || '').trim();
        if (!beneficiaryId || !/^\d+$/.test(beneficiaryId)) throw new Error('PULSE patient identity is incomplete. No prescription was loaded.');
        if (!actualCard || actualCard !== expectedCard) throw new Error('The PULSE Card Number does not match Mini Screens. No prescription was loaded.');
        const requiredIds = [
            'ctl00_ContentPlaceHolderBody_hfAGREEMENTID',
            'ctl00_ContentPlaceHolderBody_hfPolicyID',
            'ctl00_ContentPlaceHolderBody_hfContractID',
            'ctl00_ContentPlaceHolderBody_hfEndorsementID',
            'ctl00_ContentPlaceHolderBody_hfProductID',
            'ctl00_ContentPlaceHolderBody_hfPayerID'
        ];
        if (requiredIds.some(id => !String(document.getElementById(id)?.value || '').trim())) {
            throw new Error('PULSE did not provide all required patient agreement details.');
        }
        const approvalRequired = document.getElementById('ctl00_ContentPlaceHolderBody_hdnIsApprovalIdRequired')?.value === '1';
        const approvalInput = document.getElementById('ctl00_ContentPlaceHolderBody_txtApprovalID');
        if (approvalRequired && !String(approvalInput?.value || '').trim()) {
            await toast('PULSE requires an Approval ID for this member. Enter it manually before loading the prescription.', 'error');
            await updatePending({ stage: 'approval_id_required' });
            return;
        }
        await setValue(prescriptionInput, pending.prescriptionKey);
        await waitFor(() => typeof page.GetPrescriptionDetails_CallBack === 'function' && typeof page.GetPrescriptionDetails === 'function');
        const originalCallback = page.GetPrescriptionDetails_CallBack;
        if (!originalCallback.__ydGuarded) {
            const guardedCallback = function (response) {
                const tables = response?.value?.Tables;
                const identityTable = Array.isArray(tables) ? tables.find(table => table?.Name === 'InsuredPatientInfo') : null;
                const patient = identityTable?.Rows?.[0];
                if (patient?.CARDNO && normalizeCard(patient.CARDNO) !== expectedCard) {
                    void updatePending({ stage: 'prescription_identity_mismatch' });
                    void toast('The prescription response belongs to a different Card Number. PULSE response was not loaded into the form.', 'error');
                    return;
                }
                if (patient?.BENEFICIARYID && String(patient.BENEFICIARYID) !== beneficiaryId) {
                    void updatePending({ stage: 'prescription_identity_mismatch' });
                    void toast('The prescription response belongs to a different beneficiary. PULSE response was blocked.', 'error');
                    return;
                }
                return originalCallback.apply(this, arguments);
            };
            guardedCallback.__ydGuarded = true;
            pulsePatches.push({ name: 'GetPrescriptionDetails_CallBack', original: originalCallback, wrapped: guardedCallback });
            page.GetPrescriptionDetails_CallBack = guardedCallback;
        }
        const status = document.getElementById('ctl00_ContentPlaceHolderBody_lblPrescriptionStats');
        if (document.getElementById('ctl00_ContentPlaceHolderBody_hdnIsPrescription')?.value === '1') {
            await updatePending({ stage: 'ready_for_review' });
            await toast(`PULSE prescription is already loaded and verified.\nCard: ${pending.cardNumber}\nPrescription: ${pending.prescriptionKey}\nReview all returned items before taking any action.`, 'success');
            return;
        }
        await updatePending({ stage: 'loading_prescription' });
        const button = document.getElementById('btnLoadPrescription');
        if (!button || typeof page.GetPrescriptionDetails !== 'function') throw new Error('PULSE Get Prescription control was not found.');
        button.click();
        const result = await waitFor(() => {
            const loaded = document.getElementById('ctl00_ContentPlaceHolderBody_hdnIsPrescription')?.value === '1';
            const message = String(status?.textContent || '').trim();
            const readyButton = !button.disabled && button.getAttribute('disabled') === null;
            if (loaded) return { success: true };
            if (message && readyButton) return { success: false, message };
            return null;
        }, 90000, 300).catch(() => null);
        if (!result) {
            await updatePending({ stage: 'prescription_check_required' });
            await toast('PULSE did not confirm the prescription load. Check the result on screen; automatic retry was stopped.', 'error');
            return;
        }
        if (!result.success) {
            await updatePending({ stage: 'prescription_error' });
            await toast(`PULSE could not load the prescription.\n${result.message}`, 'error');
            return;
        }
        await updatePending({ stage: 'ready_for_review' });
        await toast(`Prescription details loaded and identity verified.\nCard: ${pending.cardNumber}\nPrescription: ${pending.prescriptionKey}\nReview items, quantities and payer rules manually. Create Claim was not submitted.`, 'success');
    };

    const runPulse = async () => {
        if (destroyed || !SESSION_ID) return;
        let pending = await gmGet();
        if (!pending || pending.provider !== 'nextcare') return;
        document.title = `${pending.prescriptionIndex || 1}/${pending.totalPrescriptions || 1} - ${pending.prescriptionKey} | NextCare PULSE`;
        if (Date.now() - Number(pending.createdAt || 0) > 20 * 60 * 1000) {
            await gmDelete();
            await toast('NextCare request expired. Return to Mini Screens and open the approval again.', 'error');
            return;
        }
        if (isLogin) {
            await ready();
            if (Number(pending.prescriptionIndex || 1) === 1 && !['submitting_login', 'manual_login'].includes(pending.stage)) {
                try {
                    const login = await prepareProviderLogin('PULSE');
                    await updatePending({ stage: login.submitButton ? 'submitting_login' : 'manual_login', loginAttemptedAt: Date.now() });
                    await GM_setValue(authKey(pending.batchId), { loginStarted: true, updatedAt: Date.now() });
                    if (login.submitButton) {
                        login.submitButton.click();
                        await toast('Using the saved NextCare PULSE credentials from Dashboard. Waiting for the provider session...');
                        return;
                    }
                    await toast('PULSE credentials were filled. Complete the verification or login step manually.');
                } catch (error) {
                    await updatePending({ stage: 'manual_login' });
                    await toast(error.message || 'Unable to load PULSE credentials. Sign in manually.', 'error');
                }
            } else {
                await toast('Waiting for the first NextCare PULSE tab to sign in. Other tabs will continue automatically.');
            }
            const deadline = Date.now() + 20 * 60 * 1000;
            while (!destroyed && Date.now() < deadline) {
                const signal = await GM_getValue(authKey(pending.batchId), null);
                if (signal?.authenticated && Number(signal.updatedAt || 0) >= Number(pending.createdAt || 0)) {
                    location.replace(`${PULSE}/CreateClaim2.aspx`);
                    return;
                }
                await delay(1500);
            }
            if (!destroyed) await toast('PULSE login was not detected. Complete the login manually and retry if needed.', 'error');
            return;
        }
        if (!path.includes('/createclaim2.aspx')) {
            await GM_setValue(authKey(pending.batchId), { authenticated: true, updatedAt: Date.now() });
            await updatePending({ stage: 'opening_create_claim' });
            location.replace(`${PULSE}/CreateClaim2.aspx`);
            return;
        }
        await GM_setValue(authKey(pending.batchId), { authenticated: true, updatedAt: Date.now() });
        await ready();
        try {
            let beneficiaryId = String(document.getElementById('ctl00_ContentPlaceHolderBody_hfBeneficiaryID')?.value || '').trim();
            let cardSearch = document.getElementById('ctl00_ContentPlaceHolderBody_ucPatientSearch_txtCardNumber');
            if (!beneficiaryId && !cardSearch) {
                cardSearch = await waitFor(() => document.getElementById('ctl00_ContentPlaceHolderBody_ucPatientSearch_txtCardNumber'), 30000).catch(() => null);
                beneficiaryId = String(document.getElementById('ctl00_ContentPlaceHolderBody_hfBeneficiaryID')?.value || '').trim();
            }
            if (!beneficiaryId && !cardSearch) throw new Error('PULSE Create Claim patient search form was not found.');
            if (!beneficiaryId) {
                if (!['start', 'opening_create_claim', 'searching', 'card_mismatch', 'multiple_matches'].includes(pending.stage)) return;
                await installPulseGuards(pending);
                const cardInput = document.getElementById('ctl00_ContentPlaceHolderBody_ucPatientSearch_txtCardNumber');
                const typeSelect = document.getElementById('ctl00_ContentPlaceHolderBody_ucPatientSearch_cmbType');
                if (!cardInput) throw new Error('PULSE Card Number field was not found.');
                await setValue(cardInput, formatCard(pending.cardNumber));
                if (typeSelect && [...typeSelect.options].some(option => option.value === '2')) {
                    typeSelect.value = '2';
                    typeSelect.dispatchEvent(new page.Event('change', { bubbles: true }));
                }
                await updatePending({ stage: 'searching' });
                await waitFor(() => typeof page.CheckEligibilityorSearchbyPolicy === 'function');
                page.CheckEligibilityorSearchbyPolicy();
                await toast(`Searching NextCare PULSE Card Number: ${formatCard(pending.cardNumber)}`);
                return;
            }
            if (pending.stage === 'ready_for_review') {
                await toast(`PULSE prescription is ready for review.\nCard: ${pending.cardNumber}\nPrescription: ${pending.prescriptionKey}`);
                return;
            }
            if (['loading_prescription', 'prescription_check_required', 'prescription_error', 'approval_id_required', 'prescription_identity_mismatch', 'card_mismatch', 'error'].includes(pending.stage)) {
                await toast(`PULSE task needs manual review.\nStatus: ${pending.stage.replace(/_/g, ' ')}`, 'error');
                return;
            }
            await loadPulsePrescription(pending);
        } catch (error) {
            if (destroyed) return;
            await updatePending({ stage: 'error', error: error.message || 'PULSE workflow failed.' });
            await toast(error.message || 'Unable to continue NextCare PULSE approval.', 'error');
        }
    };

    if (IS_NICE_DEER) {
        await runNiceDeer();
        return;
    }

    if (IS_PULSE) {
        await runPulse();
        return;
    }

    if (!IS_MINI) return;

    await ready();
    if (destroyed) return;
    let connecting = false;
    let selectedProvider = '';
    let selectedPkCount = 0;
    let selectedVcnCount = 0;

    const buttonText = provider => provider === 'nextcare'
        ? `OPEN NEXTCARE PULSE APPROVAL${selectedPkCount > 1 ? ` (${selectedPkCount} PKS)` : ''}`
        : provider === 'nicedeer' ? `OPEN NICE DEER APPROVAL${selectedVcnCount > 1 ? ` (${selectedVcnCount} VCNS)` : ''}` : 'OPEN PROVIDER APPROVAL';

    const setButtonState = (loading, provider = selectedProvider) => {
        if (destroyed) return;
        const button = document.getElementById('yd-open-provider-approval');
        if (!button) return;
        const text = loading ? 'CONNECTING...' : buttonText(provider);
        if (button.disabled !== loading) button.disabled = loading;
        if (button.textContent !== text) button.textContent = text;
        const background = loading ? '#8abfe6' : provider === 'nicedeer' ? '#2875a8' : '#875a7b';
        if (button.style.backgroundColor !== background) button.style.backgroundColor = background;
        const opacity = loading ? '0.75' : '1';
        if (button.style.opacity !== opacity) button.style.opacity = opacity;
        const cursor = loading ? 'wait' : 'pointer';
        if (button.style.cursor !== cursor) button.style.cursor = cursor;
    };

    const openApproval = async () => {
        if (destroyed || connecting) return;
        const opened = [];
        try {
            const task = getTaskData();
            selectedProvider = task.provider;
            const tasks = task.provider === 'nextcare'
                ? task.prescriptionKeys.map((prescriptionKey, index) => ({
                    ...task,
                    prescriptionKey,
                    prescriptionIndex: index + 1,
                    totalPrescriptions: task.prescriptionKeys.length
                }))
                : task.provider === 'nicedeer'
                    ? task.vcns.length
                        ? task.vcns.map((vcn, index) => ({ ...task, vcn, vcnIndex: index + 1, totalVCNs: task.vcns.length }))
                        : [{ ...task, vcn: '', vcnIndex: 1, totalVCNs: 1 }]
                    : [task];

            for (const item of tasks) {
                const sessionId = randomId();
                const target = window.open('about:blank', `${TAB_PREFIX}${sessionId}`);
                if (!target) {
                    opened.forEach(entry => { try { entry.target.close(); } catch {} });
                    throw new Error('The browser blocked one or more approval tabs. Allow multiple popups for Mini Screens and try again.');
                }
                target.name = `${TAB_PREFIX}${sessionId}`;
                opened.push({ target, sessionId, item: { ...item, sessionId } });
            }

            connecting = true;
            selectedPkCount = task.provider === 'nextcare' ? task.prescriptionKeys.length : 0;
            selectedVcnCount = task.provider === 'nicedeer' ? task.vcns.length : 0;
            setButtonState(true, task.provider);
            await Promise.all(opened.map(async entry => {
                await gmSet(entry.item, entry.sessionId);
                const destination = task.provider === 'nextcare'
                    ? `${PULSE_LOGIN}&yd_session=${encodeURIComponent(entry.sessionId)}`
                    : `${LOGIN}?yd_session=${encodeURIComponent(entry.sessionId)}`;
                entry.target.location.replace(destination);
            }));

            await toast(task.provider === 'nextcare'
                ? `Opened ${opened.length} NextCare PULSE page${opened.length === 1 ? '' : 's'}.\nCard: ${task.cardNumber}\nPKs: ${task.prescriptionKeys.join(', ')}\nLog in once; the other tabs will continue automatically.`
                : task.vcns.length
                    ? `Opened ${opened.length} NiceDeer search page${opened.length === 1 ? '' : 's'}.\nPayer: ${task.payerName}\nUnique VCNs: ${task.vcns.join(', ')}`
                    : `Opened one NiceDeer search page.\nPayer: ${task.payerName}\nReference: ${task.reference}`,
            'success');
        } catch (error) {
            opened.forEach(entry => { try { if (!entry.target.closed) entry.target.close(); } catch {} });
            await toast(error.message || 'Unable to start provider approval.', 'error');
        } finally {
            connecting = false;
            setButtonState(false, selectedProvider);
        }
    };

    const refreshProviderButton = () => {
        if (destroyed || connecting) return;
        try {
            const payer = getMiniValue('Payer');
            if (!payer) return;
            selectedProvider = normalize(payer).includes('nextcare') ? 'nextcare' : 'nicedeer';
            selectedPkCount = selectedProvider === 'nextcare' ? getPrescriptionKeys().length : 0;
            selectedVcnCount = selectedProvider === 'nicedeer' ? getMiniVCNs().length : 0;
            setButtonState(false, selectedProvider);
        } catch {}
    };

    const mountButton = () => {
        if (destroyed || !document.body) return;
        const footer = [...document.querySelectorAll('footer')].find(node =>
            [...node.querySelectorAll('button')].some(button => normalize(button.textContent).includes('unabletosubmit'))
        );
        if (!footer) return;
        const unableButton = [...footer.querySelectorAll('button')].find(button =>
            normalize(button.textContent).includes('unabletosubmit')
        );
        const target = unableButton?.parentElement;
        if (!target?.parentElement) return;
        let wrapper = document.getElementById('yd-open-provider-approval-wrap');
        if (!wrapper) {
            wrapper = document.createElement('div');
            wrapper.id = 'yd-open-provider-approval-wrap';
            const button = document.createElement('button');
            button.id = 'yd-open-provider-approval';
            button.type = 'button';
            button.textContent = 'OPEN PROVIDER APPROVAL';
            button.setAttribute('aria-label', 'Open Provider Approval');
            button.className = 'w-60 mx-1 flex inline-flex px-6 py-2 items-center justify-center border border-transparent text-sm font-extrabold rounded-xl text-white';
            Object.assign(button.style, {
                width: '240px',
                minHeight: '38px',
                backgroundColor: '#875a7b',
                borderColor: '#68465f',
                color: '#ffffff',
                fontSize: '14px',
                fontWeight: '800',
                lineHeight: '20px',
                whiteSpace: 'nowrap',
                cursor: 'pointer'
            });
            button.addEventListener('click', openApproval);
            wrapper.appendChild(button);
        }
        if (wrapper.parentElement !== target.parentElement || wrapper.nextElementSibling !== target) {
            target.parentElement.insertBefore(wrapper, target);
        }
        refreshProviderButton();
    };

    observer = new MutationObserver(mountButton);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    mountButton();

    })();
})(window);
