/**
 * GA4 bootstrap. Loads gtag.js on deployed hosts only so localhost
 * development does not create production analytics sessions.
 */
(function () {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
  };

  var host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    return;
  }

  var script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=G-0S54NJRN55';
  document.head.appendChild(script);
  window.gtag('js', new Date());
  window.gtag('config', 'G-0S54NJRN55', { send_page_view: false });
})();
