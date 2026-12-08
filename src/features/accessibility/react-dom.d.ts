// react-dom은 웹(react-native-web)에서 함께 설치됩니다. 돋보기에 필요한 부분만 선언합니다.
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';
  export function createPortal(children: ReactNode, container: Element | DocumentFragment): ReactPortal;
}
