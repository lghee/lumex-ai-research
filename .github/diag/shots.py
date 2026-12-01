import sys,asyncio
from playwright.sync_api import sync_playwright
pages=['stocks/','stocks/after-hours/','stocks/whales/','stocks/daily/','stocks/scanner/','stocks/bots/','stocks/breadth/','stocks/sectors/','stocks/derivatives/','stocks/financials/','stocks/earnings/','stocks/watchlist/','stocks/compare/','stocks/performance/','glossary/stocks/','stocks/nvda/','stock-chart/']
with sync_playwright() as p:
  b=p.chromium.launch()
  for w,h,mob in [(390,844,True),(1280,900,False)]:
    ctx=b.new_context(viewport={'width':w,'height':h},is_mobile=mob,has_touch=mob,user_agent='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36' if mob else None)
    pg=ctx.new_page()
    for u in pages:
      try:
        r=pg.goto('https://lumexbot.com/'+u,wait_until='domcontentloaded',timeout=40000);pg.wait_for_timeout(3500)
        info=pg.evaluate("()=>({sw:document.documentElement.scrollWidth,W:document.documentElement.clientWidth,h:document.documentElement.scrollHeight,title:document.title,small:[...document.querySelectorAll('main *')].filter(e=>e.offsetParent&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(getComputedStyle(e).fontSize)<12).length,ver:[...document.querySelectorAll('link[href*=lumex-pro]')].map(l=>l.href.split('ver=')[1]).filter(Boolean)[0]||''})")
        print(w,u,r.status if r else None,info,flush=True)
        pg.screenshot(path=f"out/{w}_{u.strip('/').replace('/','_') or 'home'}.png",full_page=True)
      except Exception as e:print(w,u,'ERR',str(e)[:120],flush=True)
    ctx.close()
  b.close()
