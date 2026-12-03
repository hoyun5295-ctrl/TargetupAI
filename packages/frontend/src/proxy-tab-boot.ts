/**
 * ★ 2026-12-03 대신 작업 탭이면 첫 화면 전에 그 탭만의 저장소로 바꾼다(utils/team-proxy-mode installProxyTabStorage).
 * main.tsx 맨 위 import — 다른 모듈이 localStorage 를 읽기 전에 돈다.
 */
import { installProxyTabStorage } from './utils/team-proxy-mode';

installProxyTabStorage(window);
