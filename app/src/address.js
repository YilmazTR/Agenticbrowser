// Decides whether text typed in the address bar is an address or a search.
const SEARCH = {
  brave: { name: 'Brave Search', home: 'https://search.brave.com/', query: 'https://search.brave.com/search?q=' },
  startpage: { name: 'Startpage', home: 'https://www.startpage.com/', query: 'https://www.startpage.com/do/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', home: 'https://duckduckgo.com/', query: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', home: 'https://www.google.com/', query: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', home: 'https://www.bing.com/', query: 'https://www.bing.com/search?q=' },
};

const isWeb = url => { try { return ['http:', 'https:'].includes(new URL(url).protocol); } catch { return false; } };

function toUrl(text, engine) {
  text = text.trim();
  if (/^https?:\/\//i.test(text) && isWeb(text)) return new URL(text).href;
  if (!/\s/.test(text)) {
    if (/^(localhost|127(\.\d{1,3}){3}|\[::1\])(:\d+)?([/?#]|$)/i.test(text)) return 'http://' + text;
    if (/^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.(\p{L}{2,}|xn--[\w-]+)(:\d+)?([/?#]|$)/u.test(text) && isWeb('https://' + text))
      return new URL('https://' + text).href;
    if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(text) && isWeb('http://' + text)) return 'http://' + text;
  }
  return (SEARCH[engine] || SEARCH.brave).query + encodeURIComponent(text);
}

module.exports = { SEARCH, toUrl, isWeb };
