import axios from 'axios'

const api = axios.create({
  // In production, keep API requests on the Vercel origin. vercel.json proxies
  // /api to Render, which keeps the HTTP-only session cookie first-party.
  baseURL: import.meta.env.PROD ? '/api' : (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'),
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

let csrfToken = ''
api.interceptors.request.use((config) => {
  if (!['get', 'head', 'options'].includes((config.method || 'get').toLowerCase()) && csrfToken) {
    config.headers['X-CSRF-Token'] = csrfToken
  }
  return config
})
const data = (request) => request.then((response) => response.data)
export async function initializeCsrf() {
  const response = await api.get('/auth/csrf')
  csrfToken = response.data.csrfToken
}
export const getCurrentUser = () => data(api.get('/auth/me'))
export const login = (credentials) => data(api.post('/auth/login', credentials))
export const register = (credentials) => data(api.post('/auth/register', credentials))
export const logout = () => data(api.post('/auth/logout'))
export const getDashboard = () => data(api.get('/dashboard'))
export const getIncidents = (status) => data(api.get('/incidents', { params: status ? { status } : {} }))
export const createService = (service) => data(api.post('/services', service))
export const updateService = (id, service) => data(api.patch(`/services/${id}`, service))
export const deleteService = (id) => data(api.delete(`/services/${id}`))
export const checkService = (id) => data(api.post(`/services/${id}/check`))
export const getChecks = (id) => data(api.get(`/services/${id}/checks`, { params: { limit: 50 } }))
export const acknowledgeIncident = (id) => data(api.patch(`/incidents/${id}/acknowledge`))

export function apiError(error) {
  return error.response?.data?.message || (error.code === 'ERR_NETWORK'
    ? 'The OpsPulse API is unavailable. Start the backend and check VITE_API_BASE_URL.'
    : error.message || 'The request could not be completed.')
}
