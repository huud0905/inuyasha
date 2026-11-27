/**
 * UIHelper.js
 * Tiện ích hỗ trợ tạo DOM element, hiển thị toast và quản lý trạng thái nút bấm.
 */

export class UIHelper {
    /**
     * Tạo phần tử HTML với thuộc tính và con
     * @param {string} tag
     * @param {Object} [attrs={}]
     * @param {Array|string|HTMLElement} [children=[]]
     * @returns {HTMLElement}
     */
    static createElement(tag, attrs = {}, children = []) {
        const el = document.createElement(tag);
        
        for (const [key, value] of Object.entries(attrs)) {
            if (value === undefined || value === null) continue;
            
            if (key === 'class' || key === 'className') {
                el.className = value;
            } else if (key === 'style' && typeof value === 'string') {
                el.style.cssText = value;
            } else if (key.startsWith('on') && typeof value === 'function') {
                const eventName = key.slice(2).toLowerCase();
                el.addEventListener(eventName, value);
            } else if (key === 'dataset' && typeof value === 'object') {
                for (const [dk, dv] of Object.entries(value)) {
                    el.dataset[dk] = dv;
                }
            } else if (typeof value === 'boolean') {
                if (value) el.setAttribute(key, '');
            } else {
                el.setAttribute(key, value);
            }
        }
        
        if (children) {
            const childList = Array.isArray(children) ? children : [children];
            for (const child of childList) {
                if (child === null || child === undefined) continue;
                if (typeof child === 'string' || typeof child === 'number') {
                    el.appendChild(document.createTextNode(String(child)));
                } else if (child instanceof HTMLElement || child instanceof Node) {
                    el.appendChild(child);
                }
            }
        }
        
        return el;
    }

    /**
     * Hiển thị thông báo nhanh (Toast)
     * @param {HTMLElement} container
     * @param {string} message
     * @param {'info'|'success'|'error'|'warn'} [type='info']
     * @param {number} [duration=3000]
     */
    static showToast(container, message, type = 'info', duration = 3000) {
        if (!container) {
            container = document.getElementById('toast-layer') || document.body;
        }
        
        const toast = UIHelper.createElement('div', {
            class: `toast toast-${type}`,
            style: `
                padding: 10px 18px;
                margin-bottom: 8px;
                border-radius: 6px;
                font-family: 'InuFont', Arial, sans-serif;
                font-size: 14px;
                color: #fff;
                background: ${type === 'error' ? 'rgba(184, 46, 46, 0.92)' : type === 'success' ? 'rgba(46, 139, 87, 0.92)' : 'rgba(28, 25, 38, 0.92)'};
                border: 1px solid ${type === 'error' ? '#e74c3c' : type === 'success' ? '#2ecc71' : '#d4af37'};
                box-shadow: 0 4px 12px rgba(0,0,0,0.5);
                animation: toast-in 0.25s ease-out;
                pointer-events: auto;
            `
        }, message);
        
        container.appendChild(toast);
        
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-10px)';
            toast.style.transition = 'all 0.3s ease';
            setTimeout(() => {
                if (toast.parentNode) {
                    toast.parentNode.removeChild(toast);
                }
            }, 300);
        }, duration);
    }

    /**
     * Bật/tắt trạng thái đang nạp của nút bấm
     * @param {HTMLButtonElement} btn
     * @param {boolean} isLoading
     * @param {string} text
     */
    static setButtonLoading(btn, isLoading, text) {
        if (!btn) return;
        btn.disabled = isLoading;
        if (text) {
            btn.textContent = text;
        }
    }
}

export default UIHelper;
