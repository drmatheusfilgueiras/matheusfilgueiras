# Visualizador 3D — matheusfilgueiras.com/visualizador3d

Ferramenta de visualização e montagem de modelos CAD integrada ao portfólio React/Vite. As transformações ocorrem no navegador e não modificam os arquivos originais.

## Formatos e arquitetura

- STL binário ou ASCII: Three.js e STLLoader.
- OBJ: Three.js e OBJLoader. Grupos e malhas são carregados; materiais externos MTL e texturas externas não são buscados automaticamente.
- PLY ASCII e binário (little-endian ou big-endian): Three.js e PLYLoader. Malhas com faces são trianguladas para inspeção. Cores por vértice são preservadas quando presentes, inclusive em escaneamentos odontológicos. Nos modelos sem normais, a importação calcula normais suavizadas entre vértices coincidentes (até 900 mil vértices para limitar a memória), sem editar as coordenadas ou as cores. Malhas com normais fornecidas pelo scanner conservam os dados originais.
- STEP / STP: @sunbox/occt-import-js (OpenCascade, LGPL-2.1) transforma o B-Rep em malhas triangulares dentro de Web Worker. O módulo WebAssembly é servido do próprio domínio; os arquivos não são enviados a servidores.
- Three.js (MIT): renderização local em WebGL.

O módulo STEP é solicitado somente quando necessário. Não há conversão por PHP ou serviço remoto.

## Funcionalidades

- Seleção múltipla ou arrastar vários arquivos, modelo de exemplo e limite de 80 MB por arquivo.
- Sobreposição de arquivos em camadas independentes, cada uma com seleção, visibilidade, remoção e controle deslizante de transparência (0–100%).
- Manipuladores no próprio canvas para mover (setas por eixo e arraste central orientado pela câmera), girar (anéis coloridos por eixo) e redimensionar (alças); seleção por camada ou conjunto, sem campos numéricos.
- Cadeado de escala proporcional ativado inicialmente; desativado, os eixos podem ser redimensionados independentemente.
- Seleção diretamente por clique na malha, com contorno azul e identificação na barra de propriedades, sem caixa de seleção. Shift + clique adiciona ou remove peças da seleção, inclusive de diferentes arquivos. Clique sem Shift substitui a seleção; clique no fundo limpa a seleção.
- A seleção múltipla usa um pivô temporário no centro geométrico para manipular posição, orientação e escala de todas as peças juntas; não é necessário alterar suas hierarquias nem seus arquivos de origem.
- Seletor nativo de cor e paleta de cores rápidas aplicam a mesma cor a todas as peças selecionadas, sem alterar os arquivos originais. Arrastar um manipulador desativa temporariamente a órbita da câmera.
- Importação preservando as coordenadas e transformações originais de cada arquivo; modelos superior e inferior exportados em um mesmo referencial permanecem em oclusão. O comando Enquadrar ajusta somente a câmera ao conjunto visível, inclusive quando ele está distante da origem global.
- Rotação, zoom, panorâmica, enquadramento e modos perspectiva/ortográfico.
- Vistas isométrica, frente, trás, topo, base, esquerda e direita.
- Grade, eixos, arestas, malha de arame e fundos claro/escuro.
- Iluminação de estúdio com luz principal, preenchimento e recorte; sombras suaves projetadas em um plano transparente sob o objeto. O tamanho da luz e da área de sombra se ajusta automaticamente às dimensões do modelo. A sombra é recalculada na importação ou ao alterar visibilidade, evitando recomputação desnecessária a cada quadro.
- Lista de componentes, seleção e ocultação de peças.
- Dimensões do volume envolvente, contagem de peças e triângulos.
- Distância reta entre dois pontos sobre superfícies trianguladas.
- Captura PNG da tela.

## Limitações

- STEP é triangulado somente para visualização, sem edição paramétrica ou medição exata sobre B-Rep. As transformações não são exportadas para um arquivo CAD.
- STL, OBJ e PLY não definem unidade física. As dimensões são os valores numéricos do arquivo; a unidade escolhida apenas rotula os valores.
- A ferramenta de medição informa distância euclidiana entre pontos na malha, não metrologia certificada.
- PLY contendo somente nuvem de pontos (sem faces) não é suportado nesta versão: a ferramenta exige malhas triangulares para transformações, cortes e análises.
- Importações grandes podem consumir muita memória. Arquivos acima de 80 MB são rejeitados.
- O navegador precisa de suporte a WebGL, Web Workers e WebAssembly.
- Os modelos não são persistidos no servidor nem transmitidos à hospedagem.

## Deploy e testes

O build executa npm ci e npm run build. Os testes do visualizador usam node --test tests/cad-viewer.test.mjs.

O pré-render produz dist/visualizador3d.html, disponibilizado pela regra Apache em .htaccess. O CSP permite WebAssembly com wasm-unsafe-eval e worker-src self, sem scripts remotos. A extensão .wasm recebe MIME application/wasm.

## Licenças

- Three.js — MIT: https://github.com/mrdoob/three.js
- @sunbox/occt-import-js — LGPL-2.1: https://github.com/SunboX/occt-import-js
- OpenCascade — https://dev.opencascade.org/

Os avisos de licença das dependências distribuídas devem ser preservados.


## Inspeção por recorte (visualização não destrutiva)

A ferramenta **Recorte**, na barra direita de Propriedades, exibe dois controles deslizantes nas bordas do canvas (inferior horizontal e direita vertical). Cada controle ajusta um plano de corte independente. A orientação da câmera é capturada no início do primeiro recorte e fica fixa no espaço 3D, permitindo girar a câmera ou mudar de vista para analisar a mesma seção sem alterá-la. Só após zerar ambas as barras os planos passam a adotar a orientação da vista atual no próximo recorte. **Restaurar recorte** retorna os dois controles a zero. Desativar a ferramenta restaura os materiais e remove os planos, mantendo os valores para reativação. Os cortes são aplicados apenas no renderizador WebGL, a todas as peças visíveis; não modificam a malha STL/OBJ/STEP nem exportam geometria. As superfícies de corte são abertas (não há geração de tampas sólidas).


## Histórico reversível e exclusão por teclado

- **Ctrl+Z:** desfaz a última edição; **Ctrl+Y** (ou Ctrl+Shift+Z): refaz. No macOS, usa-se também **⌘+Z / ⌘+Shift+Z**.
- Editáveis no histórico: posição, orientação, escala, cor, transparência, visibilidade, exclusão de peças/camadas e recorte temporário. Cada arraste do manipulador 3D gera um único passo; os sliders registram o gesto inteiro em vez de um passo para cada valor intermediário.
- Selecione uma ou várias peças (Shift + clique) e pressione **Delete** para excluí-las da montagem visual; **Ctrl+Z** permite recuperá-las, pois os objetos são mantidos na memória da sessão. O botão de remoção de uma camada também usa exclusão reversível.
- O histórico guarda até 60 estados na memória da página, é limpo quando a cena é descartada e não altera os arquivos de origem.

## Precisão com Shift durante as transformações

Segure **Shift enquanto arrasta** as alças 3D para ativar incrementos precisos: **posição de 0,1 unidade do modelo** (0,1 mm em STEP, e em STL/OBJ apenas quando a geometria foi construída em milímetros), **orientação de 10°** e **escala em passos de 0,1**. Soltar Shift retorna ao movimento livre; o cadeado de escala proporcional continua independente dessa opção. O recorte usa a barra inferior para deslocar o plano vertical da esquerda para a direita e a barra direita para deslocar o plano horizontal de baixo para cima. Ao iniciar o primeiro corte a orientação fica travada; trocar a vista não modifica a seção. Zere as duas barras antes de iniciar uma seção orientada por uma nova vista.


## Duplicação de componentes e leitura numérica de transformações

No explorador esquerdo, o botão **Duplicar** de cada peça cria uma nova peça na mesma camada, renomeada com **(cópia)** e levemente deslocada para facilitar sua seleção. Sua geometria e materiais são clonados, permitindo transformações e cores independentes. O procedimento integra o histórico Ctrl+Z/Ctrl+Y.

Enquanto o manipulador 3D é arrastado, surge uma etiqueta próxima ao próprio gizmo, com valores em português: **Δ posição** por eixo, **Δ rotação** em graus por eixo e **escala** em porcentagem comparada ao estado original da peça. Para múltiplas peças, a etiqueta informa a mudança da operação coletiva atual. Os valores de posição são unidades da geometria (mm somente quando essa unidade é conhecida/assumida), e não alteram a precisão do modelo. A etiqueta some ao encerrar o arraste.


## Medições avançadas e Vista expandida (painel direito)

- **Medições avançadas**: selecione Distância (dois pontos), Ângulo (três pontos, segundo ponto no vértice), Diâmetro (distância entre dois pontos escolhidos como extremidades), Raio (metade dessa distância) ou Espessura pontual (raio projetado da superfície em direção ao interior, até a primeira interseção com a mesma malha fechada). Diâmetro e raio **não** constituem ajuste automático de cilindros/círculos; são estimativas baseadas nos pontos indicados. Espessura não equivale a um mapa de espessura mínima e pode falhar em malhas abertas, com normais inconsistentes ou sobrepostas.
- Cada medida concluída mantém marcadores, linha e etiqueta numérica no canvas. O painel direito lista as medições e oferece remoção individual ou limpeza total. A geometria e os arquivos originais permanecem intocados.
- **Vista expandida**: controla a separação temporária dos componentes do conjunto por um slider de 0% a 100%. Os deslocamentos são calculados a partir das posições iniciais da sessão de expansão e aplicados aos pivôs individuais. **Restaurar montagem** (0%) devolve a disposição anterior à expansão sem alterar o arquivo fonte. O progresso integra Ctrl+Z/Ctrl+Y; um arraste do slider é registrado como uma operação.


## Iluminação a partir da vista atual

O botão **Iluminar desta vista**, posicionado logo abaixo do cubo de orientação no canvas, captura a direção da câmera no instante do clique e reposiciona a luz direcional principal para iluminar os objetos a partir dessa perspectiva. A direção fica estável ao girar a câmera posteriormente, podendo ser redefinida com outro clique. A luz continua apontada para o centro do conjunto visível; o cálculo da região de sombras é atualizado. Limpar o workspace restaura a iluminação padrão. Não há modificação das malhas nem dos arquivos de origem.


## Análise geométrica — interferências e mapa de espessura

No painel direito **Análise geométrica**, o usuário escolhe **Interferências** ou **Espessura**.

- **Detector de interferências:** escolha duas peças visíveis e clique em **Detectar interferências**. O algoritmo primeiro verifica se suas caixas delimitadoras se intersectam. Se houver sobreposição, amostra até 240 faces por objeto e testa se os pontos estão dentro da outra malha por paridade de interseções de raios. Pontos suspeitos aparecem em vermelho no canvas. A contagem representa **amostras classificadas como internas**, não o número real de contatos, o volume de interferência ou a profundidade de penetração. Resultados negativos **não garantem ausência de colisão**, principalmente em contatos pequenos, malhas abertas, malhas não manifold e superfícies com problemas de orientação.
- **Mapa de espessura:** selecione uma peça e clique em **Gerar mapa de espessura**. São amostradas até 240 faces e emitidos raios ao interior da própria malha para estimar a distância até a superfície oposta. Os valores encontrados são propagados aos vértices pelo vizinho amostrado mais próximo (busca espacial acelerada) e interpolados visualmente pelo renderizador. A legenda usa **azul (menor) → ciano → amarelo → vermelho (maior)**; os limites exibidos correspondem aproximadamente aos percentis 5 e 95 das amostras válidas, não necessariamente aos extremos reais. A estimativa pressupõe uma malha fechada e normais consistentes; **não é ensaio dimensional nem mapa garantido de espessura mínima**.
- Para evitar travamentos prolongados, a versão interativa limita o processamento a **900 mil triângulos e 2,7 milhões de vértices por peça**. Peças acima desses limites exibem erro orientativo e podem exigir simplificação antes da análise.
- **Limpar análise e restaurar cores** remove os marcadores ou o material provisório de espessura e restaura os materiais e a geometria originais. Mover, editar cores, ocultar, remover peças ou desfazer operações invalida a análise, que deve ser executada novamente. Os arquivos CAD importados não são alterados pelas duas verificações.

O processamento usa uma hierarquia espacial de triângulos (BVH) em memória para acelerar as interseções de raios. Isso permite inspecionar malhas odontológicas mais densas; o cálculo continua sendo uma **estimativa amostrada**, não um resultado de metrologia validado.

## Coordenadas originais e modelos odontológicos em oclusão

Cada camada importada preserva as posições e transformações de seu arquivo, sem translação automática ao centro da cena. Isso permite carregar, por exemplo, malhas da arcada superior e inferior que tenham sido exportadas no **mesmo referencial de coordenadas** e manter sua relação oclusal original. O encaixe correto depende da exportação: arquivos enviados por sistemas distintos ou com matrizes de referência diferentes não serão alinhados automaticamente. O recurso **Enquadrar** move a câmera para o centro dos limites combinados e não modifica nenhum objeto. Movimentos feitos manualmente com os manipuladores continuam independentes e podem ser desfeitos com Ctrl+Z.

## Definição de superfícies PLY

- O importador PLY utiliza acabamento fosco (metalness 0, roughness 0,88) para reduzir reflexos excessivos durante a inspeção de superfícies dentárias.
- Se o arquivo não possui normais, vértices da mesma posição recebem normais médias a partir de triângulos adjacentes, reduzindo marcas artificiais entre faces em escaneamentos não indexados. A geometria de origem, topologia e cores por vértice permanecem iguais; a alteração é somente de iluminação/sombreamento.
- Se o arquivo já fornece normais, o visualizador as respeita; modelos acima do limite de suavização mantêm a alternativa convencional para evitar alocação excessiva. O ajuste não inventa detalhes ausentes nem aumenta a resolução real da malha.


## Padronização das ferramentas no painel direito

As ferramentas agora utilizam um único padrão visual: ícones/botões organizados em uma grade compacta no início da barra de Propriedades. **Informações, Medir, Vista expandida, Recorte, Posição, Orientação, Escala, Cores, Interferências, Espessura e Exibição** abrem seus controles em **uma área contextual única logo abaixo da grade**. Selecionar outra ferramenta substitui os detalhes anteriores; clicar no botão ativo ou no X recolhe o painel. Desfazer, Refazer, Enquadrar, Isométrica e Capturar continuam sendo ações instantâneas. O painel recolhido à direita preserva atalhos compactos para abrir Informações, Medir e Exibição.

A troca de ferramenta desativa os manipuladores de transformação e o modo de clique para medições quando não são mais necessários. As operações não destrutivas já realizadas — como recortes, separação de peças e mapas de análise — mantêm seus estados próprios, independentemente de qual painel está aberto. Todas as opções passam a compartilhar margens, tipografia, cores e botões de ação, evitando controles abertos simultaneamente em seções desconexas.


## Modelador 3D — Etapa 1 (fundação)

A mesma página `/visualizador3d` passou a oferecer dois modos de interface no cabeçalho: **Visualizar** (inspeção já existente) e **Modelar** (ferramentas básicas de edição). Ambos usam o mesmo motor de cena, as mesmas camadas e o mesmo histórico. O modo Modelar mantém a grade de **dois botões por linha** no painel direito e apenas um painel contextual expandido de cada vez.

### Ferramentas disponibilizadas

1. **Criar formas**: cubo, esfera, cilindro e cone por gesto direto no canvas (pressionar, arrastar e soltar). As dimensões aparecem em tempo real; Shift mantém proporções. Cada forma é criada como camada independente na posição desenhada e pode ser movida, rotacionada e redimensionada depois. Não há centralização automática dos arquivos odontológicos importados.
2. **Exportar**: STL binário e PLY binário; escolha entre as peças visíveis do conjunto ou somente a seleção. As matrizes globais são consideradas para preservar a posição dos objetos em sistemas compartilhados, inclusive arcadas em oclusão. Partes e camadas ocultas ou excluídas não entram no arquivo. STL armazena somente geometria e não inclui cores ou unidades físicas; PLY preserva atributos de cores por vértice quando presentes.
3. **Histórico de edições**: a criação de formas é registrada no mesmo Ctrl+Z / Ctrl+Y utilizado pelas transformações existentes. Ao desfazer a inserção, a camada e as peças criadas deixam de ser exibidas; refazer restaura suas posições e visibilidade. As malhas importadas não são alteradas.
4. **Ferramentas reaproveitadas**: posição, orientação, escala e cores das peças. Os demais controles continuam disponíveis em Visualizar.

### Arquitetura e preparação das próximas etapas

- `src/lib/cadModeling.js`: núcleo de criação de geometrias simples, seleção dos objetos para exportação e serialização. Não altera o material ou a malha de origem; utiliza matrizes de mundo.
- `src/lib/cadEngine.js`: integra o núcleo ao motor, utiliza camadas e seleção já existentes e registra inserções no histórico. O registro de histórico foi expandido para tratar camadas adicionadas depois de uma captura anterior.
- `src/pages/CadViewerPage.jsx`: alternância de modos e painéis contextuais de criação e exportação; `CadViewerPage.css`: aparência correspondente.
- **Etapa 2 (primeira implementação)**: união, diferença e interseção entre malhas fechadas, com pré-visualização, confirmação não destrutiva, histórico e validação básica da topologia.
- **Etapa 3 (primeira implementação)**: pincéis de escultura (suavizar, inflar, reduzir, puxar, empurrar, achatar), editando a geometria numa cópia reversível com limite de vértices.
- **Etapa 4 (não implementada ainda)**: corte permanente, separação de malhas, fechamento de superfícies e reparo.

**Critérios de validação**: abrir dois modelos em oclusão no mesmo sistema de coordenadas; inserir um cilindro e movê-lo; testar desfazer/refazer da inserção; exportar o conjunto e a seleção em STL e PLY; reabrir cada arquivo exportado e comparar as coordenadas e orientações; verificar que peças ocultas não são exportadas. Validar também importações de PLY com cores e objetos com transformação aplicada. O recurso não é apresentado como ferramenta de metrologia ou preparação para impressão certificada até passar por esses testes reais no navegador.


### Criação de formas diretamente no canvas (arrastar e soltar)

No modo **Modelar**, abra **Criar formas**, escolha cubo, esfera, cilindro ou cone e pressione o **botão esquerdo** sobre a área 3D. Enquanto arrasta, uma prévia translúcida acompanha o ponteiro, e as medidas aparecem ao lado do cursor (largura, altura e profundidade; ou diâmetro e altura para cilindros e cones). **Shift** impõe dimensões proporcionais: cubos deixam de ser paralelepípedos, esferas deixam de ser elipsoides e altura/diâmetro das formas cilíndricas e cônicas coincidem. A prévia é confirmada ao **soltar o botão esquerdo**; clique sem arraste relevante (menos de 5 pixels), **Escape**, perda de foco, troca de ferramenta e `pointercancel` descartam a prévia sem criar objetos.

A forma é criada **sobre a mesa global XY (Z = 0)**, independentemente da orientação da câmera. O eixo vertical de todos os objetos é sempre **Z**, nunca a direção da visualização. A posição horizontal acompanha o arraste projetado sobre a mesa; a base permanece apoiada em Z = 0. Para caixas e esferas sem Shift, o arraste define as dimensões X/Y e a altura Z inicial é 60% da maior dimensão; para cilindros e cones, o deslocamento X determina o diâmetro e o deslocamento Y determina a altura real ao longo do eixo Z. Shift iguala as dimensões relevantes. É possível refinar a altura posteriormente pela ferramenta **Escala**. A operação não desloca escaneamentos importados e mantém suas coordenadas. O gesto captura o ponteiro e suspende temporariamente a órbita.

A forma confirmada vira camada independente e entra no histórico de desfazer/refazer. A criação não modifica outras geometrias e preserva sua relação espacial. O modo de desenho permanece ativo até escolher outra ferramenta, permitindo repetir o gesto para criar mais objetos.


## Modelador 3D — Etapa 2: operações booleanas

No modo **Modelar**, abra a ferramenta **Booleanas**, escolha **Diferença (A − B)**, **União (A + B)** ou **Interseção (A ∩ B)**, selecione duas peças visíveis e pressione **Pré-visualizar resultado**. A prévia aparece destacada em azul, enquanto os objetos A e B ficam temporariamente ocultos. **Cancelar prévia** devolve a cena à aparência anterior, sem qualquer alteração no modelo ou no histórico. **Confirmar e criar nova peça** acrescenta uma malha independente e mantém A e B no explorador de peças, ocultas (e recuperáveis). **Ctrl+Z** restaura a situação anterior, inclusive as peças originais, e **Ctrl+Y** refaz.

O cálculo considera as matrizes globais das malhas e não recentraliza as coordenadas: os arquivos odontológicos alinhados em oclusão conservam o mesmo sistema espacial. As malhas são tratadas em cópias temporárias; nenhuma malha original é recortada. Exportações STL/PLY do conjunto usam a malha booleana já consolidada e respeitam a visibilidade das peças.

### Limites e segurança

- Motor: `three-bvh-csg` com `three-mesh-bvh`, carregados apenas ao abrir uma operação booleana. O projeto usa `three-bvh-csg@0.0.19` com `three-mesh-bvh@0.9.18`.
- Somente operações entre **duas malhas triangulares fechadas e com orientação consistente**. A checagem inicial quantiza posições próximas e verifica as incidências das arestas. Arquivos com bordas abertas, buracos, faces degeneradas ou topologia não-manifold são recusados, com mensagem explicativa.
- Limite inicial de **80 mil triângulos por peça** e **320 mil triângulos no resultado**, para limitar o consumo de memória e o risco de travamento do navegador. Isso significa que malhas de scanner odontológico muito densas precisarão de uma etapa posterior de reparo/simplificação; **não** há simplificação automática nesta etapa.
- Os atributos do resultado são normalizados e o intervalo de desenho é eliminado antes da exportação, evitando erros de serialização associados a buffers reservados de CSG.
- A implementação não assegura resultados clinicamente validados: casos tangentes, superfícies auto-intersectantes, defeitos sutis e operações numericamente instáveis ainda podem produzir erros. Uma malha pós-CSG também passa por verificação topológica. Testar os resultados em software independente antes de fabricar peças.

**Testes importantes para homologação:** subtrair um cilindro de um cubo com ambos em posições diferentes da origem; confirmar que o furo atravessa o sólido; desfazer e refazer; exportar STL e reimportar; testar união e interseção entre cubos sobrepostos; testar dois modelos fechados distantes da origem (coordenadas de paciente); rejeitar superfícies abertas e malhas de scanner com furos; testar cancelamento da prévia; testar a mesma sequência com vista isométrica e lateral.


## Modelador 3D — Etapa 3: escultura direta em malhas

Abra **Modelar → Esculpir** na barra direita. A ferramenta aparece imediatamente abaixo do botão acionado. Selecione **uma única malha** diretamente na cena 3D e escolha o pincel por um botão (sem listas suspensas). Os seis modos iniciais são: **Suavizar** (redistribuir vértices segundo os vizinhos), **Inflar/Reduzir** (movimento ao longo das normais), **Puxar/Empurrar** (movimento na direção da câmera ou contrária) e **Achatar** (aproximar da tangente local). Ajuste o **raio** e a **intensidade** nos controles abaixo dos botões e **arraste o botão esquerdo** sobre a superfície para modificar a malha. O círculo de pré-visualização acompanha o ponteiro. O botão direito continua sendo usado para navegar com a câmera.

Cada traço atua em uma cópia da geometria, sem alterar a origem do arquivo ou os outros objetos; ao soltá-lo, a nova geometria se torna uma revisão independente. **Ctrl+Z/Ctrl+Y** alterna entre revisões, inclusive após a transformação do modelo. A função reconhece vértices duplicados em posições idênticas (comuns em STL) e tenta movê-los juntos, reduzindo o risco de rachaduras no desenho. Pincéis de suavização usam a vizinhança da topologia da malha; normalização da superfície e preservação estrita de volume não são garantidas.

**Limites da primeira implementação:** até **75.000 vértices por peça**; acima disso, simplificar o arquivo antes de esculpir. O processamento é local no navegador e, por enquanto, ainda não incorpora remalhamento, subdivisão automática ou testes completos de segurança para impressão. A superfície esculpida pode necessitar reparo antes de uso técnico. Validar inicialmente em malhas de teste, não diretamente em trabalhos clínicos.
