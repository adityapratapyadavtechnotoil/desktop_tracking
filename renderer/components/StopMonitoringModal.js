class StopMonitoringModal {
    constructor() {
        this.overlay = null;
        this.onCancel = null;
        this.onSkip = null;
        this.onSubmit = null;
        this.cards = [];
        this.createModal();
    }

    createModal() {
        this.overlay = document.createElement('div');
        this.overlay.className = 'project-modal-overlay';
        this.overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(3, 7, 18, 0.85);
            backdrop-filter: blur(12px);
            z-index: 2000;
            display: none;
            align-items: center;
            justify-content: center;
            padding: 16px;
            box-sizing: border-box;
        `;

        const modal = document.createElement('div');
        modal.style.cssText = `
            width: 100%;
            max-width: 352px;
            background: #0f172a;
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 24px;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7);
            display: flex;
            flex-direction: column;
            overflow: hidden;
            max-height: 90vh;
            pointer-events: auto;
            position: relative;
            z-index: 2001;
        `;

        modal.innerHTML = `
            <div id="modal-title" style="padding: 20px 20px 16px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); font-size: 18px; font-weight: 800; color: #fff; letter-spacing: -0.02em;">
                Project Work Update
            </div>
            
            <div id="project-list-container" style="padding: 16px; overflow-y: auto; max-height: 240px; flex: 1; display: flex; flex-direction: column; gap: 10px; pointer-events: auto; position: relative; z-index: 2001;">
                <!-- Project cards go here -->
            </div>

            <div id="modal-error" style="padding: 0 16px; color: #f87171; font-size: 13px; font-weight: 500; display: none; margin-bottom: 12px;">
                Please provide update and hours for all projects.
            </div>

            <div style="padding: 16px; background: rgba(0,0,0,0.2); border-top: 1px solid rgba(255, 255, 255, 0.1); display: flex; flex-direction: column; gap: 10px;">
                <button id="p-modal-submit" style="width: 100%; height: 44px; background: linear-gradient(135deg, var(--primary), #003756); color: white; border: none; border-radius: 12px; font-weight: 700; font-size: 14px; cursor: pointer; box-shadow: 0 8px 12px -3px rgba(0, 0, 0, 0.3); transition: all 0.3s ease;">
                    Submit & Stop
                </button>
                <div id="p-modal-button-row" style="display: flex; gap: 10px; width: 100%;">
                    <button id="p-modal-cancel" style="flex: 1; height: 40px; background: transparent; border: 1px solid rgba(255,255,255,0.2); border-radius: 12px; color: #94a3b8; font-weight: 600; font-size: 13px; cursor: pointer; transition: all 0.3s ease;">
                        Cancel
                    </button>
                    <button id="p-modal-skip" style="flex: 1; height: 40px; background: rgba(51, 65, 85, 0.5); border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; color: #cbd5e1; font-weight: 600; font-size: 13px; cursor: pointer; transition: all 0.3s ease;">
                        Stop without Update
                    </button>
                </div>
            </div>
        `;

        this.overlay.appendChild(modal);
        document.body.appendChild(this.overlay);

        this.overlay.querySelector('#p-modal-cancel').onclick = () => this.hide(true);
        this.overlay.querySelector('#p-modal-submit').onclick = () => this.handleSubmit();
        this.overlay.querySelector('#p-modal-skip').onclick = () => this.handleSkip();
    }

    show(projects, options) {
        this.onCancel = options.onCancel;
        this.onSkip = options.onSkip;
        this.onSubmit = options.onSubmit;

        // Update Title & Submit button label
        const titleEl = this.overlay.querySelector('#modal-title');
        titleEl.innerText = options.title || "Project Work Update";

        const submitBtn = this.overlay.querySelector('#p-modal-submit');
        if (submitBtn) {
            submitBtn.innerText = options.submitText || "Submit & Stop";
        }

        // Handle Mandatory / Skip / Cancel button visibility
        const cancelBtn = this.overlay.querySelector('#p-modal-cancel');
        const skipBtn = this.overlay.querySelector('#p-modal-skip');
        const buttonRow = this.overlay.querySelector('#p-modal-button-row');

        if (options.isMandatory) {
            cancelBtn.style.display = 'none';
            skipBtn.style.display = 'none';
            if (buttonRow) buttonRow.style.display = 'none';
        } else {
            cancelBtn.style.display = 'block';
            skipBtn.style.display = options.allowSkip === false ? 'none' : 'block';
            if (buttonRow) buttonRow.style.display = 'flex';
        }

        const container = this.overlay.querySelector('#project-list-container');
        container.innerHTML = '';
        this.cards = [];
        this.hideError();

        projects.forEach(project => {
            const card = new window.ProjectUpdateCard(project);
            this.cards.push(card);
            container.appendChild(card.element);
        });

        this.overlay.style.display = 'flex';
    }

    hide(triggerCancel = false) {
        this.overlay.style.display = 'none';
        if (triggerCancel && this.onCancel) this.onCancel();
    }

    showError(msg) {
        const err = this.overlay.querySelector('#modal-error');
        err.innerText = msg || "Please provide update and hours for all projects.";
        err.style.display = 'block';
    }

    hideError() {
        this.overlay.querySelector('#modal-error').style.display = 'none';
        this.cards.forEach(c => c.clearValidationError());
    }

    handleSubmit() {
        this.hideError();
        const projectData = [];

        this.cards.forEach(card => {
            const data = card.getData();
            projectData.push(data);
        });

        const hasAnyUpdate = projectData.some(p => p && typeof p.update === 'string' && p.update.trim().length > 0);
        if (!hasAnyUpdate) {
            this.showError("Please enter a work update for at least one project before submitting.");
            return;
        }

        if (this.onSubmit) {
            this.onSubmit(projectData);
            this.overlay.style.display = 'none';
        }
    }

    handleSkip() {
        if (this.onSkip) {
            this.onSkip();
            this.overlay.style.display = 'none';
        }
    }
}

window.StopMonitoringModal = new StopMonitoringModal();
