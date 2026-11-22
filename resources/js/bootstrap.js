import axios from 'axios';
import { getCsrfHeaders } from './lib/csrf';

window.axios = axios;

window.axios.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest';
window.axios.defaults.withCredentials = true;

// Automatically attach CSRF tokens to every axios request
axios.interceptors.request.use((config) => {
    config.headers = config.headers || {};
    config.headers['X-Requested-With'] = 'XMLHttpRequest';

    const csrfHeaders = getCsrfHeaders();
    if (csrfHeaders['X-CSRF-TOKEN'] && !config.headers['X-CSRF-TOKEN']) {
        config.headers['X-CSRF-TOKEN'] = csrfHeaders['X-CSRF-TOKEN'];
    }
    if (csrfHeaders['X-XSRF-TOKEN'] && !config.headers['X-XSRF-TOKEN']) {
        config.headers['X-XSRF-TOKEN'] = csrfHeaders['X-XSRF-TOKEN'];
    }

    return config;
});
