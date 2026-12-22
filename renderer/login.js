const loginForm = document.getElementById('login-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const rememberMeCheckbox = document.getElementById('remember-me');
const togglePasswordBtn = document.getElementById('toggle-password');
const eyeIcon = document.getElementById('eye-icon');
const loginBtn = document.getElementById('login-btn');
const errorMessage = document.getElementById('error-message');

// Load saved credentials & any logout reason
window.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const reason = params.get('reason');
    if (reason === 'session_taken_over') {
        errorMessage.innerText = 'Logged out: your account logged in on another device.';
    } else if (reason === 'token_expired') {
        errorMessage.innerText = 'Session expired. Please sign in again.';
    }

    const remembered = await window.electronAPI.getRememberedCredentials();
    if (remembered && remembered.email) {
        emailInput.value = remembered.email;
        if (remembered.password) {
            passwordInput.value = remembered.password;
        }
        rememberMeCheckbox.checked = true;
    } else {
        const savedEmail = localStorage.getItem('remembered_email');
        if (savedEmail) {
            emailInput.value = savedEmail;
            rememberMeCheckbox.checked = true;
        }
    }

    // Display version
    const version = await window.electronAPI.getAppVersion();
    const versionEl = document.getElementById('app-version');
    if (versionEl) {
        versionEl.innerText = `v${version}`;
    }
});

// Toggle password visibility
togglePasswordBtn.addEventListener('click', () => {
    const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
    passwordInput.setAttribute('type', type);

    // Update icon
    if (type === 'text') {
        eyeIcon.innerHTML = `
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
            <line x1="1" y1="1" x2="23" y2="23"></line>
        `;
    } else {
        eyeIcon.innerHTML = `
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
        `;
    }
});

loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const email = emailInput.value;
    const password = passwordInput.value;
    const rememberMe = rememberMeCheckbox.checked;

    // UI state: loading
    loginBtn.disabled = true;
    loginBtn.classList.add('loading');
    errorMessage.innerText = '';

    try {
        const loginRes = await window.electronAPI.login({ email, password });
        if (loginRes.error || !loginRes.result) {
            throw new Error(loginRes.error || 'Failed to connect to authentication server');
        }

        const result = loginRes.result;
        console.log("login login", result);
        if (result.success) {
            // Handle Remember Me
            await window.electronAPI.saveRememberedCredentials({ email, password, rememberMe });
            if (rememberMe) {
                localStorage.setItem('remembered_email', email);
            } else {
                localStorage.removeItem('remembered_email');
            }

            // Ensure tenantId is passed to the main process
            const userData = result.data && result.data.user ? result.data.user : (result.data || {});
            if (loginRes.token && !userData.token) {
                userData.token = loginRes.token;
            }
            
            // If the backend returns tenantId outside of the user object, attach it
            if (result.data && result.data.tenantId && !userData.tenantId) {
                userData.tenantId = result.data.tenantId;
            } else if (result.tenantId && !userData.tenantId) {
                userData.tenantId = result.tenantId;
            }

            // If the backend returns activeSession (for Device A -> B handoff), pass it along
            if (result.data && result.data.activeSession && !userData.activeSession) {
                userData.activeSession = result.data.activeSession;
            } else if (result.activeSession && !userData.activeSession) {
                userData.activeSession = result.activeSession;
            }

            window.electronAPI.loginSuccess(userData);
        } else {
            errorMessage.innerText = result.message || 'Invalid email or password';
        }
    } catch (error) {
        console.error('Login error:', error);
        errorMessage.innerText = 'Failed to connect to authentication server';
    } finally {
        loginBtn.disabled = false;
        loginBtn.classList.remove('loading');
    }
});

// App Auto-Update Modal
(function initUpdateUI() {
    const updateModal = document.getElementById('update-modal');
    const updateTitle = document.getElementById('update-title');
    const updateText = document.getElementById('update-text');
    const progressWrap = document.getElementById('update-progress-wrap');
    const progressBar = document.getElementById('update-progress-bar');
    const restartBtn = document.getElementById('update-restart-btn');
    const laterBtn = document.getElementById('update-later-btn');
    if (!updateModal || !window.electronAPI || !window.electronAPI.onUpdateStatus) return;

    let dismissedVersion = null;

    function handleUpdateState(state) {
        if (!state || state.status === 'idle') return;
        if (dismissedVersion === state.version) return;

        const ver = state.version ? `v${state.version}` : 'new version';
        if (state.status === 'downloading') {
            updateTitle.innerText = 'Downloading Update';
            updateText.innerText = `Downloading TrackDesk ${ver} (${state.percent || 0}%)...`;
            progressWrap.classList.remove('hidden');
            progressBar.style.width = `${state.percent || 0}%`;
            restartBtn.classList.add('hidden');
            updateModal.classList.add('active');
        } else if (state.status === 'downloaded') {
            updateTitle.innerText = 'Update Ready';
            updateText.innerText = `TrackDesk ${ver} has been downloaded. Restart to apply the update.`;
            progressWrap.classList.add('hidden');
            restartBtn.classList.remove('hidden');
            updateModal.classList.add('active');
        }
    }

    if (restartBtn) {
        restartBtn.addEventListener('click', () => {
            restartBtn.disabled = true;
            restartBtn.innerText = 'Restarting...';
            window.electronAPI.installUpdate();
        });
    }

    if (laterBtn) {
        laterBtn.addEventListener('click', async () => {
            const current = await window.electronAPI.getUpdateState();
            if (current && current.version) dismissedVersion = current.version;
            updateModal.classList.remove('active');
        });
    }

    window.electronAPI.onUpdateStatus(handleUpdateState);
    window.electronAPI.getUpdateState().then(handleUpdateState);
})();
