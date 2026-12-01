import { ArrowLeft } from 'lucide-react';
import catalog from '../../../shared/fixtures/guitar-voicings-v2.json';

/** Served by the app itself (web/public): the LGPL source must be available where the binary is. */
export const LAME_FILES = '/third-party/lame';

const WRAPPER_NOTICE = `MIT License

Copyright (c) 2020-2024 arseneyr

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** Public page: the licences require their notices where the software is distributed. */
export function LicensesView({ onNavigateHome }: { onNavigateHome: () => void }) {
  return (
    <main
      className="min-h-screen w-full max-w-3xl mx-auto px-4 text-[var(--text-primary)]"
      style={{ paddingTop: 'max(20px, var(--safe-area-top))', paddingBottom: 'max(32px, var(--safe-area-bottom))' }}
    >
      <button
        type="button"
        onClick={onNavigateHome}
        className="action-icon-btn flex items-center justify-center rounded-lg text-[var(--text-secondary)]"
        style={{ width: '44px', height: '44px' }}
        aria-label="Voltar para a página inicial"
      >
        <ArrowLeft size={20} />
      </button>
      <h1>Licenças de terceiros</h1>
      <h2>chords-db</h2>
      <p>
        Parte dos diagramas de violão deriva do projeto{' '}
        <a href="https://github.com/tombatossals/chords-db" target="_blank" rel="noreferrer">chords-db</a>, usado sob a licença MIT.
      </p>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.8rem' }}>{catalog.provenance.notice}</pre>

      <h2>LAME (codificador MP3)</h2>
      <p>
        <strong>A compressão em MP3 do LouvAIO, nas versões que a oferecem, usa o LAME 3.100, uma biblioteca coberta pela GNU Library General Public
        License (LGPL), versão 2 ou posterior.</strong>{' '}
        O LAME não tem garantia. Projeto:{' '}
        <a href="https://www.mp3dev.org" target="_blank" rel="noreferrer">www.mp3dev.org</a>.
      </p>
      <p>
        Direitos autorais © 1999–2017 Mark Taylor, Takehiro Tominaga, Robert Hegemann, Gabriel Bouvigne, Alexander
        Leidinger e demais autores identificados no código-fonte.
      </p>
      <ul>
        <li><a href={`${LAME_FILES}/LGPL-2.0.txt`} target="_blank" rel="noreferrer">Texto da licença LGPL 2.0</a></li>
        <li><a href={`${LAME_FILES}/lame-3.100-98db548-source.tar.gz`} download>Código-fonte da versão distribuída do LAME</a></li>
        <li><a href={`${LAME_FILES}/wasm-media-encoders-0.7.0-build-source.tar.gz`} download>Código de ligação e arquivos de compilação</a></li>
        <li><a href={`${LAME_FILES}/MODIFICACOES.txt`} target="_blank" rel="noreferrer">Modificações no código e como compilar</a></li>
      </ul>
      <p>
        Você pode usar outra versão do LAME: na compressão, abra “Opção avançada” e escolha o seu arquivo{' '}
        <code>mp3.wasm</code>, compilado com a mesma interface. Modificar o LAME para uso próprio e fazer engenharia
        reversa para depurar essas modificações é permitido.
      </p>

      <h2>wasm-media-encoders</h2>
      <p>
        Usado para executar o LAME no navegador, sob a licença MIT:
      </p>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.8rem' }}>{WRAPPER_NOTICE}</pre>
    </main>
  );
}
