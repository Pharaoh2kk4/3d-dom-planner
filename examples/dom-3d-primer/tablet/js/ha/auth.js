// Тестовая подмена: настоящего входа в Home Assistant здесь нет.
export async function getAuth() { return { accessToken: "test", expired: false, refresh: async () => {} }; }
export async function logout() {}
