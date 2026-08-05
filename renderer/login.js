const loginForm = document.getElementById('login-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const rememberMeCheckbox = document.getElementById('remember-me');
const togglePasswordBtn = document.getElementById('toggle-password');
const eyeIcon = document.getElementById('eye-icon');
const loginBtn = document.getElementById('login-btn');
const errorMessage = document.getElementById('error-message');

// Load saved credentials
window.addEventListener('DOMContentLoaded', async () => {
    const savedEmail = localStorage.getItem('remembered_email');
    if (savedEmail) {
        emailInput.value = savedEmail;
        rememberMeCheckbox.checked = true;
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
        const response = await fetch('https://office-time-tracking-zfzf.vercel.app/api/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, password })
        });

        const result = await response.json();
        console.log("login login", result);
        if (result.success) {
            // Handle Remember Me
            if (rememberMe) {
                localStorage.setItem('remembered_email', email);
            } else {
                localStorage.removeItem('remembered_email');
            }

            // Ensure tenantId is passed to the main process
            const userData = result.data && result.data.user ? result.data.user : (result.data || {});
            
            // If the backend returns tenantId outside of the user object, attach it
            if (result.data && result.data.tenantId && !userData.tenantId) {
                userData.tenantId = result.data.tenantId;
            } else if (result.tenantId && !userData.tenantId) {
                userData.tenantId = result.tenantId;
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
