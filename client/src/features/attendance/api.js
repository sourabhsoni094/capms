import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const attendanceApi = {
  today: () => data(api.get('/attendance/today')),
  clock: (direction, body) => data(api.post(`/attendance/clock-${direction}`, body)),
  mine: (month) => data(api.get('/attendance/mine', { params: { month } })),
  register: (params) => data(api.get('/attendance/register', { params })),
  editDay: (userId, date, body) => data(api.put(`/attendance/register/${userId}/${date}`, body)),
  clearDay: (userId, date) => data(api.delete(`/attendance/register/${userId}/${date}`)),
  requests: (params) => data(api.get('/attendance/requests', { params })),
  request: (body) => data(api.post('/attendance/requests', body)),
  withdraw: (id) => data(api.delete(`/attendance/requests/${id}`)),
  decide: (id, body) => data(api.post(`/attendance/requests/${id}/decide`, body)),
};

/** Every attendance query starts with this key, so one call reloads whatever is on screen. */
export function useRefreshAttendance() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['attendance'] });
}

/** The browser's position as { latitude, longitude, accuracy }. */
export const currentPosition = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share your location. Try another one.'));
    return navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Your firm records where you clock in. Allow location access for this site, then try again.'
              : 'Your location could not be found. Turn on location services and try again.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  });
