// Sends every request on www.io27.com to the same path and query on io27.com.
export default {
  fetch(request) {
    const url = new URL(request.url);
    return Response.redirect(`https://io27.com${url.pathname}${url.search}`, 301);
  },
};
