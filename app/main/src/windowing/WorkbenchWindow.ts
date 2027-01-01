import { app, BrowserWindow, Menu, shell } from 'electron';
import type { ServerEvents } from '../server';
import type {Logger} from '../RemoteLogger';
import { server as hostServer } from '../server';

export class WorkbenchWindow {
  private window: BrowserWindow;
  private login?: BrowserWindow;
  constructor(port: number, server: ServerEvents,logger?:Logger) {
    this.window = new BrowserWindow({
      title: 'Vaalwright', width: 1280, height: 880, minWidth: 780, minHeight: 600,
      backgroundColor: '#11171c', show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    this.window.setMenu(Menu.buildFromTemplate([
      { label: 'Workbench', submenu: [{ label: 'Close window', click: () => this.window.hide() }] },
      { role: 'editMenu' }, { role: 'viewMenu' },
    ]));
    this.window.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    this.window.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(`http://127.0.0.1:${port}/`)) { event.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
    });
    let quitting = false;
    app.on('before-quit', () => { quitting = true; });
    let lastRecovery=0;
    this.window.webContents.on('render-process-gone',(_event,details)=>{
      logger?.write(`error [workbench renderer] ${details.reason}; exit ${details.exitCode}`);
      if(quitting||this.window.isDestroyed()||Date.now()-lastRecovery<60000)return;
      lastRecovery=Date.now();
      // Restore the saved inputs only. Do not automatically retry trade queries
      // or present a partially completed calculation as a finished comparison.
      this.window.webContents.reload();
    });
    this.window.on('close', event => { if (!quitting) { event.preventDefault(); this.window.hide(); } });
    this.window.loadURL(`http://127.0.0.1:${port}/?workbench=1`);
    const login = () => {
      const announce = (state: 'opening' | 'opened' | 'closed' | 'error', message: string) => server.sendEventTo('broadcast', { name: 'MAIN->CLIENT::workbench-auth', payload: { state, message } });
      const reveal = () => { if (this.login && !this.login.isDestroyed()) { if (this.login.isMinimized()) this.login.restore(); this.login.show(); this.login.moveTop(); this.login.focus(); } };
      if (this.login && !this.login.isDestroyed()) { reveal(); announce('opened', 'Trade sign-in is open.'); return; }
      announce('opening', 'Opening trade sign-in…');
      this.login = new BrowserWindow({ title: 'Sign in to trade', width: 1000, height: 800,
        show: false, autoHideMenuBar: true, backgroundColor: '#182027',
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
      this.login.once('ready-to-show', reveal);
      this.login.once('closed', () => { this.login = undefined; announce('closed', 'Sign-in window closed. Refresh the comparison to retry trade.'); });
      this.login.webContents.on('did-finish-load', () => { reveal(); announce('opened', 'Trade sign-in is open. Sign in there, then check the item again.'); });
      this.login.webContents.on('did-fail-load', (_event, code, description) => { if (code !== -3) announce('error', `Trade sign-in could not load: ${description}.`); });
      this.login.webContents.setWindowOpenHandler(({url}) => ({ action: /^https:\/\//.test(url) ? 'allow' : 'deny', overrideBrowserWindowOptions: { parent: this.login, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } } }));
      this.login.loadURL('https://www.pathofexile.com/login').catch(() => {});
      reveal();
    };
    hostServer.on('request', (request, response) => {
      if (request.url !== '/workbench/login') return;
      response.setHeader('content-type', 'application/json');
      const origin = request.headers.origin;
      if (request.method !== 'POST' || (origin && ![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin))) { response.writeHead(403); response.end(JSON.stringify({error:'This command must come from the workbench.'})); return; }
      try { login(); response.end(JSON.stringify({state:'opened'})); }
      catch (error) { response.writeHead(500); response.end(JSON.stringify({error:(error as Error).message})); }
    });
    server.onEventAnyClient('CLIENT->MAIN::plan-item', ({clipboard}) => {
      if (!clipboard || clipboard.length > 100000) return;
      this.show();
      server.sendEventTo('broadcast', {name:'MAIN->CLIENT::item-text',payload:{target:'craft-optimizer',clipboard,position:{x:0,y:0},focusOverlay:false}});
    });
    server.onEventAnyClient('CLIENT->MAIN::user-action', ({ action }) => {
      if (action === 'open-workbench') this.show();
      if (action === 'workbench-login') {
        login();
      }
    });
  }
  show() { if (this.window.isMinimized()) this.window.restore(); this.window.show(); this.window.focus(); }
}
