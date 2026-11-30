// ==UserScript==
// @name         NiceDeer Direct Approval
// @namespace    https://mini-screens.yodawy.com/
// @version      1
// @author       Mohamed Saleh
// @description  Find and verify MiniScreens beneficiaries in NiceDeer.
// @match        https://mini-screens.yodawy.com/approval-task-view/*
// @match        https://nicedeer.net/Account/Login*
// @match        https://nicedeer.net/Account/SwitchDomain*
// @match        https://nicedeer.net/Apps/NewPharmacy/Beneficiary/Search*
// @run-at       document-start
// ==/UserScript==

(async () => {
    'use strict';

    const TOOL_ID = 'TOOL-021';
    const sharedStore = window.YODAWY_SHARED_STORE;
    if (!sharedStore || typeof sharedStore.get !== 'function' || typeof sharedStore.set !== 'function' || typeof sharedStore.remove !== 'function' || typeof sharedStore.list !== 'function' || typeof sharedStore.listen !== 'function' || typeof sharedStore.unlisten !== 'function') {
        throw new Error('YODAWY shared Tampermonkey storage is unavailable.');
    }
    const registry = window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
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

    const ND = 'https://nicedeer.net';
    const LOGIN = `${ND}/Account/Login`;
    const SWITCH_DOMAIN = `${ND}/Account/SwitchDomain?UserDefaultDomain=6`;
    const SEARCH = `${ND}/Apps/NewPharmacy/Beneficiary/Search`;
    const KEY = 'yd_nice_deer_pending_approval';
    const TAB = 'YODAWY_NICE_DEER_SESSION';
    const isNiceDeer = location.hostname === 'nicedeer.net';
    const path = location.pathname.toLowerCase();
    const isLogin = path.includes('/account/login');
    const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
    const normalizeDigits = value => String(value || '').replace(/\D/g, '');
    const visible = element => Boolean(element && element.getClientRects().length);
    const getLoginForm = () => {
        const passwordInput = [...document.querySelectorAll('input[type="password"]')].find(visible);
        const form = passwordInput?.form || passwordInput?.closest('form');
        if (!form) return null;
        const inputs = [...form.querySelectorAll('input')].filter(input => visible(input) && !['hidden', 'submit', 'button', 'checkbox', 'radio'].includes(input.type));
        const usernameInput = inputs.find(input => /user|login|email/i.test([input.name, input.id, input.autocomplete].join(' ')) && input.type !== 'password') || inputs.find(input => ['text', 'email'].includes(input.type) && input !== passwordInput);
        if (!usernameInput) return null;
        const submitButton = [...form.querySelectorAll('button[type="submit"],input[type="submit"],button:not([type])')].find(visible);
        return { form, usernameInput, passwordInput, submitButton };
    };
    const setInputValue = (input, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(input, value);
        else input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const loginWithStoredCredentials = async pending => {
        await ready();
        const login = await waitFor(getLoginForm, 12000, 250);
        if (!login) {
            showLogin();
            await notify('NiceDeer login form was not detected. Please sign in manually.');
            return;
        }
        const challenge = document.querySelector('iframe[src*="captcha" i], [class*="captcha" i], [id*="captcha" i], input[name*="otp" i], input[id*="otp" i], input[name*="verificationcode" i], input[id*="verificationcode" i]');
        if (challenge) {
            await sharedStore.set(KEY, { ...pending, stage: 'checking' });
            showLogin();
            await notify('NiceDeer requires an additional security verification. Complete it manually; beneficiary search will continue after sign-in.');
            return;
        }
        const username = String(pending.credentials?.username || '').trim();
        const password = String(pending.credentials?.password || '');
        if (!username || !password) {
            await sharedStore.set(KEY, { ...pending, stage: 'checking' });
            showLogin();
            await notify('NICE DEER credentials are missing. Configure them in Dashboard > PASSWORDS, or sign in manually.');
            return;
        }
        await sharedStore.set(KEY, { ...pending, stage: 'logging-in' });
        setInputValue(login.usernameInput, username);
        setInputValue(login.passwordInput, password);
        if (typeof login.form.requestSubmit === 'function') login.form.requestSubmit(login.submitButton || undefined);
        else HTMLFormElement.prototype.submit.call(login.form);
        await new Promise(resolve => setTimeout(resolve, 7000));
        if (login.form.isConnected && location.pathname.toLowerCase().includes('/account/login')) {
            const feedback = login.form.querySelector('[role="alert"],.validation-summary-errors,.field-validation-error,.alert-danger');
            const detail = String(feedback?.textContent || '').trim();
            showLogin();
            await notify(detail ? 'NiceDeer did not accept the saved credentials: ' + detail : 'NiceDeer login did not complete. Check the NICE DEER credentials in Dashboard > PASSWORDS and sign in manually.');
        }
    };

    let hiddenStyle;

    const hideLogin = () => {
        if (!isLogin || hiddenStyle || !document.documentElement) return;
        hiddenStyle = document.createElement('style');
        hiddenStyle.textContent = 'html{visibility:hidden!important}';
        document.documentElement.appendChild(hiddenStyle);
    };

    const showLogin = () => {
        hiddenStyle?.remove();
        hiddenStyle = null;
    };

    registerCleanup(showLogin);

    const ready = async () => {
        if (document.readyState !== 'loading') return;
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    };

    const waitFor = async (fn, timeout = 20000, interval = 250) => {
        const end = Date.now() + timeout;

        while (Date.now() < end && !destroyed) {
            const value = await fn();
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, interval));
        }

        return null;
    };

    const notify = async message => {
        await ready();
        if (!document.body) return;

        let toast = document.getElementById('yd-nd-toast');

        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'yd-nd-toast';

            Object.assign(toast.style, {
                position: 'fixed',
                top: '18px',
                right: '20px',
                zIndex: '9999999',
                background: '#20242c',
                color: '#fff',
                padding: '13px 18px',
                borderRadius: '9px',
                font: '13px Arial',
                boxShadow: '0 5px 20px #0004',
                maxWidth: '380px',
                whiteSpace: 'pre-wrap'
            });

            document.body.appendChild(toast);
        }

        toast.textContent = message;
        toast.style.display = 'block';
    };

    const getTaskData = () => {
        const root = document.querySelector('div.flex.flex-col.px-4.py-4');

        if (!root) throw new Error('Approval details container was not found.');

        const getValue = label => {
            const element = [...root.querySelectorAll('span.text-gray-600')]
                .find(node => normalize(node.textContent) === normalize(label));

            const row = element?.closest('div.flex');

            return [...(row?.children || [])]
                .find(node => node !== element && node.matches('span'))
                ?.textContent.trim().replace(/\s+/g, ' ') || '';
        };

        const payer = getValue('Payer');
        const reference = getValue('Sec. Reference') || getValue('Reference') || getValue('Partner Card');

        if (!payer) throw new Error('Payer was not found.');
        if (!/^\d{5,20}$/.test(reference)) throw new Error('Valid patient Reference was not found.');

        return { payer, reference };
    };

    const getSearchResultCard = () => {
        const label = [...document.querySelectorAll('.ColumnToRowTablet > label')]
            .find(node => normalize(node.textContent).replace(/:$/, '') === 'cardno');

        return normalizeDigits(
            label?.parentElement?.querySelector('label.NDClaimIDResult')?.textContent
        );
    };

    if (isNiceDeer) {
        if (isLogin) hideLogin();

        const pending = await sharedStore.get(KEY, null);

        if (!pending) {
            showLogin();
            return;
        }

        if (Date.now() - pending.createdAt > 15 * 60 * 1000) {
            await sharedStore.remove(KEY);
            showLogin();
            await notify('NiceDeer request expired. Return to Mini Screens and try again.');
            return;
        }

        if (isLogin) {
            if (pending.stage === 'start') {
                await sharedStore.set(KEY, { ...pending, stage: 'checking' });
                location.replace(SWITCH_DOMAIN);
                return;
            }
            if (pending.stage === 'checking' || pending.stage === 'submitted') {
                await loginWithStoredCredentials({ ...pending, stage: 'checking' });
                return;
            }
            if (pending.stage === 'logging-in') {
                await sharedStore.remove(KEY);
                showLogin();
                await notify('NiceDeer rejected the saved NICE DEER credentials. Update them in Dashboard > PASSWORDS and try again.');
                return;
            }
            showLogin();
            await notify('NiceDeer login is required. Log in manually to continue.');
            return;
        }

        if (path.includes('/account/switchdomain')) {
            const next = await waitFor(() => {
                const currentPath = location.pathname.toLowerCase();
                if (currentPath.includes('/account/login')) return 'login';
                if (currentPath.includes('/beneficiary/search')) return 'search';
                if (getLoginForm()) return 'login';
                return null;
            }, 12000, 250);
            if (next === 'login' || getLoginForm()) {
                await loginWithStoredCredentials({ ...pending, stage: 'checking' });
            } else if (!next) {
                await notify('NiceDeer could not complete the session check. Return to Mini Screens and try again.');
            }
            return;
        }

        if (path.includes('/claim/openclaim')) return;
        if (!path.includes('/beneficiary/search')) return;

        await ready();

        try {
            if (pending.stage === 'submitted') {
                const expectedReference = normalizeDigits(pending.reference);

                const matched = await waitFor(() => {
                    const actualCard = getSearchResultCard();

                    return actualCard && actualCard === expectedReference
                        ? actualCard
                        : null;
                }, 25000, 300);

                await sharedStore.remove(KEY);

                if (!matched) {
                    throw new Error('Search completed, but the beneficiary Card Number could not be verified. The page was left unchanged.');
                }

                await notify(
                    `Patient found successfully.\n` +
                    `Payer: ${pending.payer}\n` +
                    `Card No: ${matched}\n\n` +
                    `Select the required Pre-Approval manually.\n` +
                    `Automatic approval opening is disabled.`
                );

                return;
            }

            const form = document.querySelector('#searchForm');
            const payerSelect = form?.querySelector('#payerId[name="PayerId"]');
            const searchCode = form?.querySelector('#SearchCode[name="SearchCode"]');
            const beneficiaryId = form?.querySelector('#BeneficiaryId[name="BeneficiaryId"]');
            const vcn = form?.querySelector('#VCN[name="VCN"]');

            if (!form || !payerSelect || !searchCode) {
                throw new Error('Original Nice Deer search form was not found.');
            }

            const payerKey = normalize(pending.payer);
            const options = [...payerSelect.options].filter(option => option.value);

            let payerOption = options.find(option =>
                normalize(option.textContent) === payerKey
            );

            if (!payerOption) {
                const matches = options.filter(option =>
                    normalize(option.textContent).includes(payerKey) ||
                    payerKey.includes(normalize(option.textContent))
                );

                if (matches.length === 1) payerOption = matches[0];
            }

            if (!payerOption) {
                throw new Error(`Payer not found: ${pending.payer}`);
            }

            payerSelect.value = payerOption.value;
            searchCode.value = pending.reference;

            if (beneficiaryId) beneficiaryId.value = '';

            if (vcn) {
                vcn.value = '';
                vcn.disabled = false;
            }

            form.method = 'post';
            form.action = SEARCH;

            await sharedStore.set(KEY, { ...pending, stage: 'submitted' });

            await notify(`Searching ${payerOption.textContent.trim()} | ${pending.reference}`);

            HTMLFormElement.prototype.submit.call(form);

        } catch (error) {
            await sharedStore.remove(KEY);
            showLogin();
            await notify(error.message || 'Unable to open beneficiary search.');
        }

        return;
    }

    await ready();

    let connecting = false;

    const setButtonState = loading => {
        const button = document.getElementById('yd-open-nice-deer');
        if (!button) return;
        button.disabled = loading;
        button.textContent = loading ? 'CONNECTING...' : 'OPEN NICE DEER APPROVAL';
        Object.assign(button.style, {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: '240px',
            height: '36px',
            padding: '8px 18px',
            margin: '0 4px',
            border: '1px solid transparent',
            borderRadius: '12px',
            backgroundColor: loading ? '#8abfe6' : '#1A9EFF',
            color: '#ffffff',
            fontFamily: 'inherit',
            fontSize: '13px',
            fontWeight: '800',
            lineHeight: '18px',
            whiteSpace: 'nowrap',
            cursor: loading ? 'wait' : 'pointer',
            opacity: loading ? '0.75' : '1'
        });
    };

    const openNiceDeer = async () => {
        if (connecting || destroyed) return;

        let target;

        try {
            const { payer, reference } = getTaskData();

            target = window.open('about:blank', TAB);

            if (!target) {
                throw new Error('Allow popups for Mini Screens.');
            }

            connecting = true;
            setButtonState(true);

            const api = window.YODAWY_API_ENGINE;
            if (typeof api?.getInsurancePasswords !== 'function') throw new Error('Dashboard credentials service is unavailable. Open the Dashboard on Mini Screens and try again.');
            const response = await api.getInsurancePasswords();
            if (response?.success !== true || !Array.isArray(response.credentials)) throw new Error('Unable to retrieve NICE DEER credentials from Dashboard > PASSWORDS.');
            const credentials = response.credentials.find(item => item.provider === 'NICE_DEER');
            if (!credentials?.username?.trim() || !credentials?.password) throw new Error('Configure a Username and Password for NICE DEER in Dashboard > PASSWORDS first.');

            await sharedStore.set(KEY, {
                payer,
                reference,
                createdAt: Date.now(),
                stage: 'start',
                credentials: {
                    username: String(credentials.username).trim(),
                    password: String(credentials.password)
                }
            });

            target.location.replace(LOGIN);

            await notify(`Connecting to Nice Deer | ${payer} | ${reference}`);

        } catch (error) {
            if (target && !target.closed) target.close();

            await notify(error.message || 'Unable to start Nice Deer search.');

        } finally {
            connecting = false;
            setButtonState(false);
        }
    };

    const mountFooterButton = () => {
        if (destroyed) return;
        const footer = document.querySelector('footer.fixed.bottom-0');
        if (!footer) return;
        const buttons = [...footer.querySelectorAll('button')];
        const labelOf = button => String(button.innerText || button.textContent || button.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const unableButton = buttons.find(button => /unable to submit/.test(labelOf(button)));
        const submitButton = buttons.find(button => /^submit$/.test(labelOf(button)));
        const anchor = unableButton?.parentElement || submitButton;
        const actions = anchor?.parentElement;
        if (!actions || !anchor) return;
        let wrapper = document.getElementById('yd-open-nice-deer-wrap');
        let button = wrapper?.querySelector('#yd-open-nice-deer');
        if (!wrapper) {
            wrapper = document.createElement('div');
            wrapper.id = 'yd-open-nice-deer-wrap';
        }
        Object.assign(wrapper.style, {
            display: 'inline-flex',
            flex: '0 0 auto',
            alignItems: 'center',
            verticalAlign: 'middle'
        });
        if (!button) {
            button = document.createElement('button');
            button.id = 'yd-open-nice-deer';
            button.type = 'button';
            button.className = 'w-60 mx-1 flex inline-flex px-6 py-2 items-center justify-center border border-transparent text-sm font-extrabold rounded-xl text-white bg-royal-blue';
            wrapper.appendChild(button);
        }
        button.onclick = openNiceDeer;
        setButtonState(connecting);
        if (wrapper.parentElement !== actions || wrapper.nextElementSibling !== anchor) {
            actions.insertBefore(wrapper, anchor);
        }
    };

    let observedFooter = null;
    let mountTimer = null;
    let footerObserver = null;
    const attachFooterObserver = () => {
        const footer = document.querySelector('footer.fixed.bottom-0');
        if (footer === observedFooter) return;
        footerObserver?.disconnect();
        observedFooter = footer;
        if (!footer) return;
        footerObserver = new MutationObserver(() => {
            if (mountTimer || destroyed) return;
            mountTimer = window.setTimeout(() => {
                mountTimer = null;
                mountFooterButton();
            }, 60);
        });
        footerObserver.observe(footer, { childList: true, subtree: true });
        mountFooterButton();
    };
    const pageObserver = new MutationObserver(() => {
        if (!observedFooter?.isConnected) attachFooterObserver();
    });
    pageObserver.observe(document.documentElement, { childList: true, subtree: true });
    registerCleanup(async () => {
        pageObserver.disconnect();
        footerObserver?.disconnect();
        if (mountTimer) window.clearTimeout(mountTimer);
        document.getElementById('yd-open-nice-deer-wrap')?.remove();
        document.getElementById('yd-nd-toast')?.remove();
    });
    attachFooterObserver();

})();