// ==UserScript==
// @name         Yodawy - Multi Provider Approval
// @namespace    https://mini-screens.yodawy.com/
// @version      1
// @author       Mohamed Saleh
// @downloadURL   https://yodawy-dashboard.m-saleh-yodawy.workers.dev/yodawy-multi-provider-approval.user.js
// @updateURL     https://yodawy-dashboard.m-saleh-yodawy.workers.dev/yodawy-multi-provider-approval.user.js
// @match        https://mini-screens.yodawy.com/approval-task-view/*
// @match        https://nicedeer.net/*
// @match        https://pulse-egp.nextcarehealth.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// @run-at       document-start
// @noframes
// ==/UserScript==

(async () => {
    'use strict';

    const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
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
    const DASHBOARD_URL = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';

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
        while (Date.now() < end) {
            const value = await fn();
            if (value) return value;
            await delay(interval);
        }
        throw new Error('The required page element did not become available.');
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
        const setter = Object.getOwnPropertyDescriptor(page.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(input, String(value ?? ''));
        else input.value = String(value ?? '');
        input.dispatchEvent(new page.Event('input', { bubbles: true }));
        input.dispatchEvent(new page.Event('change', { bubbles: true }));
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
        const reference = secReference || getMiniValue('Reference', root) || getMiniValue('Partner Card', root);
        if (!payer) throw new Error('Payer was not found in Mini Screens.');
        const isNextCare = normalize(payer).includes('nextcare');
        if (isNextCare) {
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
        if (!/^\d{5,20}$/.test(normalizeDigits(reference))) throw new Error('A valid patient Reference was not found.');
        return {
            provider: 'nicedeer',
            payer,
            reference,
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

    const runNiceDeer = async () => {
        if (!SESSION_ID) return;
        if (isLogin && document.documentElement && !document.documentElement.querySelector('#yd-provider-login-style')) {
            const style = document.createElement('style');
            style.id = 'yd-provider-login-style';
            style.textContent = 'html{visibility:hidden!important}';
            document.documentElement.appendChild(style);
        }
        const pending = await gmGet();
        if (!pending || pending.provider !== 'nicedeer') {
            document.getElementById('yd-provider-login-style')?.remove();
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
            document.getElementById('yd-provider-login-style')?.remove();
            await toast('NiceDeer login is required. Log in manually to continue.');
            return;
        }
        if (path.includes('/claim/openclaim') || !path.includes('/beneficiary/search')) return;
        await ready();
        try {
            if (pending.stage === 'submitted') {
                const expected = normalizeDigits(pending.reference);
                const matched = await waitFor(() => {
                    const actual = getNiceDeerSearchResultCard();
                    return actual && actual === expected ? actual : null;
                }, 25000, 300).catch(() => null);
                await gmDelete();
                if (!matched) throw new Error('Search completed, but the beneficiary Card Number could not be verified. The page was left unchanged.');
                await toast(`Patient found successfully.\nPayer: ${pending.payer}\nCard No: ${matched}\n\nSelect the required Pre-Approval manually.`, 'success');
                return;
            }
            const form = document.querySelector('#searchForm');
            const payerSelect = form?.querySelector('#payerId[name="PayerId"]');
            const searchCode = form?.querySelector('#SearchCode[name="SearchCode"]');
            const beneficiaryId = form?.querySelector('#BeneficiaryId[name="BeneficiaryId"]');
            const vcn = form?.querySelector('#VCN[name="VCN"]');
            if (!form || !payerSelect || !searchCode) throw new Error('Original NiceDeer search form was not found.');
            const payerKey = normalize(pending.payer);
            const options = [...payerSelect.options].filter(option => option.value);
            let payerOption = options.find(option => normalize(option.textContent) === payerKey);
            if (!payerOption) {
                const matches = options.filter(option => normalize(option.textContent).includes(payerKey) || payerKey.includes(normalize(option.textContent)));
                if (matches.length === 1) payerOption = matches[0];
            }
            if (!payerOption) throw new Error(`Payer not found: ${pending.payer}`);
            payerSelect.value = payerOption.value;
            searchCode.value = pending.reference;
            if (beneficiaryId) beneficiaryId.value = '';
            if (vcn) {
                vcn.value = '';
                vcn.disabled = false;
            }
            form.method = 'post';
            form.action = NICE_SEARCH;
            await updatePending({ stage: 'submitted' });
            await toast(`Searching ${payerOption.textContent.trim()} | ${pending.reference}`);
            HTMLFormElement.prototype.submit.call(form);
        } catch (error) {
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
        if (!SESSION_ID) return;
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
            await toast(`Log in to NextCare PULSE in one tab.\nThis tab: ${pending.prescriptionIndex || 1}/${pending.totalPrescriptions || 1}\nPK: ${pending.prescriptionKey}\nOther tabs will continue automatically.`);
            const deadline = Date.now() + 20 * 60 * 1000;
            while (Date.now() < deadline) {
                const signal = await GM_getValue(authKey(pending.batchId), null);
                if (signal?.authenticated && Number(signal.updatedAt || 0) >= Number(pending.createdAt || 0)) {
                    location.replace(`${PULSE}/CreateClaim2.aspx`);
                    return;
                }
                await delay(1500);
            }
            await toast('PULSE login was not detected. Log in and refresh this tab to continue.', 'error');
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
    let connecting = false;
    let selectedProvider = '';
    let selectedPkCount = 0;

    const buttonText = provider => provider === 'nextcare'
        ? `OPEN NEXTCARE PULSE APPROVAL${selectedPkCount > 1 ? ` (${selectedPkCount} PKS)` : ''}`
        : provider === 'nicedeer' ? 'OPEN NICE DEER APPROVAL' : 'OPEN PROVIDER APPROVAL';

    const setButtonState = (loading, provider = selectedProvider) => {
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
        if (connecting) return;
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
                : `Connecting to NiceDeer.\nPayer: ${task.payer}\nReference: ${task.reference}`,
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
        if (connecting) return;
        try {
            const payer = getMiniValue('Payer');
            if (!payer) return;
            selectedProvider = normalize(payer).includes('nextcare') ? 'nextcare' : 'nicedeer';
            selectedPkCount = selectedProvider === 'nextcare' ? getPrescriptionKeys().length : 0;
            setButtonState(false, selectedProvider);
        } catch {}
    };

    const mountDashboardButton = () => {
        const nav = document.querySelector('#nav-wrapper');
        if (!nav) return;
        const userMenu = [...nav.querySelectorAll('.relative')].find(node => node.querySelector('button span.font-extrabold'));
        const group = userMenu?.parentElement;
        if (!group) return;
        let button = nav.querySelector('#yd-mini-dashboard-link');
        if (!button) {
            button = document.createElement('a');
            button.id = 'yd-mini-dashboard-link';
            button.href = DASHBOARD_URL;
            button.target = '_blank';
            button.rel = 'noopener noreferrer';
            button.title = 'Open Yodawy Dashboard';
            button.setAttribute('aria-label', 'Open Yodawy Dashboard');
            button.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"></rect><rect x="13" y="3" width="8" height="5" rx="1.5"></rect><rect x="13" y="10" width="8" height="11" rx="1.5"></rect><rect x="3" y="13" width="8" height="8" rx="1.5"></rect></svg><span>DASHBOARD</span>';
            Object.assign(button.style, {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                height: '34px',
                padding: '0 12px',
                marginRight: '10px',
                border: '1px solid #68465f',
                borderRadius: '8px',
                background: '#875a7b',
                color: '#ffffff',
                font: '800 11px/1 Arial,sans-serif',
                letterSpacing: '.25px',
                textDecoration: 'none',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                boxShadow: '0 1px 3px #0002',
                transition: 'background-color .15s ease, transform .15s ease'
            });
            button.addEventListener('mouseenter', () => { button.style.backgroundColor = '#68465f'; });
            button.addEventListener('mouseleave', () => { button.style.backgroundColor = '#875a7b'; });
        }
        if (button.parentElement !== group || button.nextElementSibling !== userMenu) group.insertBefore(button, userMenu);
    };

    const mountButton = () => {
        if (!document.body) return;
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

    const refreshMiniScreenUI = () => {
        mountDashboardButton();
        mountButton();
    };
    const observer = new MutationObserver(refreshMiniScreenUI);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    refreshMiniScreenUI();
})();