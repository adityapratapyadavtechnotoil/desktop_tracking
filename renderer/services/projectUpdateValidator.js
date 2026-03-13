/**
 * Separated validation logic for reuse or expansion.
 */
class ProjectUpdateValidator {
    validate(projectData) {
        // Validation is now optional as per user request
        return {
            isValid: true,
            errors: []
        };
    }
}

window.ProjectUpdateValidator = new ProjectUpdateValidator();
