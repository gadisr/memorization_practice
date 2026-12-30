/**
 * GA4 bootstrap. Loads gtag.js only on production HTTPS apex and www.
 * Local, IP, preview, staging, test, opt-out and internal QA stay default-deny.
 */
(function () {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
  };

  function read(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function isIp(host) {
    var bare = String(host || '').replace(/^\[|\]$/g, '');
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bare) || bare.indexOf(':') !== -1;
  }

  function blockedHost(host) {
    var hostname = String(host || '').toLowerCase();
    if (!hostname) return true;
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]' || hostname === '0.0.0.0') {
      return true;
    }
    if (hostname.slice(-10) === '.localhost' || hostname.slice(-6) === '.local') return true;
    if (isIp(hostname)) return true;
    if (/(^|\.)(preview|staging|test)(\.|$)/.test(hostname)) return true;
    return hostname !== 'blindfoldcubing.com' && hostname !== 'www.blindfoldcubing.com';
  }

  var locationRef = window.location;
  if (locationRef.protocol !== 'https:' || blockedHost(locationRef.hostname)) {
    return;
  }
  if (read('bld_measurement_opt_out') === '1' || read('bld_internal_traffic') === '1') {
    return;
  }

  var script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=G-0S54NJRN55';
  document.head.appendChild(script);
  window.gtag('js', new Date());
  window.gtag('config', 'G-0S54NJRN55', { send_page_view: false });
})();
