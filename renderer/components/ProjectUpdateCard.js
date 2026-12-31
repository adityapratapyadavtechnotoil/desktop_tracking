class ProjectUpdateCard {
    constructor(project) {
        this.project = project;
        this.element = this.createCard();
    }

    createCard() {
        const card = document.createElement('div');
        card.className = 'project-card';
        card.id = `project-card-${this.project.id}`;
        card.style.cssText = `
            background: rgba(30, 41, 59, 0.4);
            padding: 20px;
            border-radius: 16px;
            margin-bottom: 16px;
            border: 1px solid rgba(255, 255, 255, 0.08);
            display: flex;
            flex-direction: column;
            gap: 16px;
            text-align: left;
            transition: all 0.3s ease;
            pointer-events: auto;
            position: relative;
            z-index: 2000;
        `;

        card.innerHTML = `
            <div style="font-weight: 700; font-size: 16px; color: #fff; border-bottom: 1px solid rgba(255, 255, 255, 0.1); padding-bottom: 10px; letter-spacing: -0.01em;">
                ${this.project.name}
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 8px;">
                <label style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em;">Work Update</label>
                <textarea 
                    class="project-update-text" 
                    placeholder="Short summary of work..."
                    style="min-height: 80px; resize: vertical; padding: 12px; border-radius: 12px; background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.1); color: white; font-family: inherit; font-size: 14px; outline: none; transition: border-color 0.3s ease; pointer-events: auto !important; position: relative; z-index: 2001; box-sizing: border-box; -webkit-appearance: none; -moz-appearance: none; appearance: none;"
                ></textarea>
            </div>

            <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px;">
                <label style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em;">Hours</label>
                <input 
                    type="number" 
                    class="project-hours" 
                    placeholder="0.0" 
                    step="0.1" 
                    min="0" 
                    max="24"
                    style="width: 80px; height: 40px; text-align: center; border-radius: 12px; background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.1); color: white; font-family: 'JetBrains Mono', monospace; font-size: 14px; outline: none; transition: border-color 0.3s ease; pointer-events: auto !important; position: relative; z-index: 2001; box-sizing: border-box; -webkit-appearance: none; -moz-appearance: none; appearance: none; padding: 8px;"
                >
            </div>
`;

        return card;
    }

    getData() {
        const updateText = this.element.querySelector('.project-update-text').value.trim();
        const rawHours = parseFloat(this.element.querySelector('.project-hours').value);
        const hours = Number.isFinite(rawHours) ? rawHours : 0;

        return {
            projectId: this.project.id,
            update: updateText,
            hoursWorked: hours
        };
    }

    setValidationError(type) {
        const target = type === 'update'
            ? this.element.querySelector('.project-update-text')
            : this.element.querySelector('.project-hours');

        target.style.borderColor = '#ef4444';
        target.style.boxShadow = '0 0 0 2px rgba(239, 68, 68, 0.2)';
    }

    clearValidationError() {
        const fields = this.element.querySelectorAll('textarea, input');
        fields.forEach(f => {
            f.style.borderColor = 'rgba(255,255,255,0.1)';
            f.style.boxShadow = 'none';
        });
    }
}

window.ProjectUpdateCard = ProjectUpdateCard;
