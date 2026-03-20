class StopMonitoringModal {
    constructor() {
        this.overlay = null;
        this.onCancel = null;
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
            padding: 24px;
        `;

        const modal = document.createElement('div');
        modal.style.cssText = `
            width: 520px;
            background: #0f172a;
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 28px;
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
            <div id="modal-title" style="padding: 24px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); font-size: 20px; font-weight: 800; color: #fff; letter-spacing: -0.02em;">
                Project Work Update
            </div>
            
            <div id="project-list-container" style="padding: 24px; overflow-y: auto; max-height: 420px; flex: 1; display: flex; flex-direction: column; gap: 8px; pointer-events: auto; position: relative; z-index: 2001;">
                <!-- Project cards go here -->
            </div>

            <div id="modal-error" style="padding: 0 24px; color: #f87171; font-size: 13px; font-weight: 500; display: none; margin-bottom: 12px;">
                Please provide update and hours for all projects.
            </div>

            <div style="padding: 24px; background: rgba(0,0,0,0.2); border-top: 1px solid rgba(255, 255, 255, 0.1); display: flex; justify-content: flex-end; gap: 16px;">
                <button id="p-modal-cancel" style="width: auto; height: 48px; padding: 0 24px; background: transparent; border: 1px solid rgba(255,255,255,0.2); border-radius: 12px; color: #94a3b8; font-weight: 600; font-size: 15px; cursor: pointer; transition: all 0.3s ease;">
                    Cancel
                </button>
                <button id="p-modal-submit" style="width: auto; height: 48px; padding: 0 28px; background: linear-gradient(135deg, var(--primary), #003756); color: white; border: none; border-radius: 12px; font-weight: 700; font-size: 15px; cursor: pointer; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.3); transition: all 0.3s ease;">
                    Submit & Stop
                </button>
            </div>
        `;

        this.overlay.appendChild(modal);
        document.body.appendChild(this.overlay);

        this.overlay.querySelector('#p-modal-cancel').onclick = () => this.hide();
        this.overlay.querySelector('#p-modal-submit').onclick = () => this.handleSubmit();
    }

    show(projects, options) {
        this.onCancel = options.onCancel;
        this.onSubmit = options.onSubmit;

        // Update Title
        const titleEl = this.overlay.querySelector('#modal-title');
        titleEl.innerText = options.title || "Project Work Update";

        // Handle Mandatory state (hide cancel button)
        const cancelBtn = this.overlay.querySelector('#p-modal-cancel');
        if (options.isMandatory) {
            cancelBtn.style.display = 'none';
        } else {
            cancelBtn.style.display = 'block';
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

    hide() {
        this.overlay.style.display = 'none';
        if (this.onCancel) this.onCancel();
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
            // Data is collected but no longer blocks submission
            projectData.push(data);
        });

        if (this.onSubmit) {
            this.onSubmit(projectData);
            this.overlay.style.display = 'none';
        }
    }
}

window.StopMonitoringModal = new StopMonitoringModal();
