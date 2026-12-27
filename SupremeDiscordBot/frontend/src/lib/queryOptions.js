// frontend/src/lib/queryOptions.js
// Общите настройки на React Query (App.jsx).
//
// `networkMode: "always"` (3.24.1): по подразбиране заявка без интернет не пада, а чака на пауза — нито „зарежда“,
// нито „грешка“ — и страниците показваха празен списък („Нямаш форми“) или „втори фактор: изключен“. Така липсата на
// мрежа е истинска грешка и се вижда „Не се зареди“. Върне ли се връзката, заявките се пускат сами.
export const QUERY_OPTIONS = {
  queries: {
    retry: 1,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    networkMode: "always",
    refetchOnReconnect: true,
  },
  mutations: { networkMode: "always" }, // запис без мрежа казва „не успя“, вместо да чака мълчаливо
};
