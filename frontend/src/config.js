const baseUrl = import.meta.env.VITE_API_URL || '';
export const API_BASE_URL = baseUrl.endsWith('/api') ? baseUrl.slice(0, -4) : baseUrl;

export const getImageUrl = (url) => {
    if (!url) return '';
    let cleanUrl = url === '/images/logo.png.jpg' ? '/images/logo.png' : url;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(cleanUrl)) {
        cleanUrl = cleanUrl.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, '');
    }
    if (cleanUrl.startsWith('http') || cleanUrl.startsWith('blob:') || cleanUrl.startsWith('data:') || cleanUrl.startsWith('/images/')) {
        return cleanUrl;
    }
    return `${API_BASE_URL}${cleanUrl.startsWith('/') ? '' : '/'}${cleanUrl}`;
};
