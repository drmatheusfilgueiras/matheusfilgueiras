# ORIGO 3D — Implantação do acervo inicial

**Projeto:** Open Repository of Interactive Geometries in Odontology  
**Slogan:** Making science tangible.  
**Primeiro catálogo:** Anatomia Dentária → Arcadas dentárias → Arcadas troquelizadas.

## Produtos e versões oficiais

| Produto | Versão | Componentes | STL originais |
| --- | --- | ---: | ---: |
| AN02-04 — Arcada superior troquelizada | V13 | 16 dentes + 1 base | 392.875.428 bytes |
| AN02-05 — Arcada inferior troquelizada | V03 | 16 dentes + 1 base | 460.683.328 bytes |
| Total | | **34** | **853.558.756 bytes** |

Os 34 STL foram extraídos dos ZIP originais recebidos. Cada base gengival estava num ZIP interno. Todos os registros possuem SHA-256, dimensões, limites XYZ, versão, nome de origem e associação ao produto. **Não existem duas cópias binariamente idênticas entre esses 34 STL**; dentes contralaterais com a mesma dimensão possuem hashes distintos e não devem ser colapsados numa única peça.

A inspeção confirma que as coordenadas estão organizadas em pares bilateralmente simétricos e em posição de montagem. Isto **não** substitui uma verificação visual do encaixe de cada troquel em sua base.

## Recursos produzidos

- **Catálogo JSON:** `origo-assets/v1/catalog.json`, com metadados dos 34 componentes, hashes e relações de produto.
- **Arquivos originais:** `origo-assets/v1/components/AN02-04/` e `AN02-05/`, sem alteração geométrica.
- **Prévia dos produtos:** `origo-assets/v1/images/`, usando os PNG oficiais presentes nos ZIP recebidos.
- **Visualização otimizada:** `origo-assets/v1/visualization/AN02-04-V13.glb` e `AN02-05-V03.glb`, com 17 componentes nomeados individualmente, material marfim/rosa e coordenadas globais preservadas.
- **Integridade de implantação:** ZIPs originais normalizados e conferidos com SHA-256; cada ZIP possui somente os 17 componentes de seu produto.

O máximo desvio absoluto entre os limites geométricos dos STL originais e os GLB otimizados foi de aproximadamente **0,038 mm** para a superior e **0,0072 mm** para a inferior, aferido nos limites XYZ por componente. Trata-se somente de controle técnico de otimização, **não** de validação anatômica, científica ou metrológica.

## Aplicação web

Rotas adicionadas à aplicação React:

- `/origo` — catálogo inicial, campo de busca, área e categoria.
- `/origo/anatomia/arcada-superior-troquelizada`
- `/origo/anatomia/arcada-inferior-troquelizada`

O ambiente usa o motor gráfico existente (`CadEngine`) e o cubo de orientação, **sem apresentar modelagem, escultura, operações booleanas ou importação livre**. Inclui seleção de componentes no modelo e odontograma FDI, botão de multisseleção em dispositivos móveis, isolamento, ocultação, aparência, medição, recorte, vista explodida, restauração e download individual dos STL. O ZIP de seleção ou conjunto é gerado no navegador a partir dos arquivos originais, com verificação de tamanho e hash.

Os controles contextuais são exibidos imediatamente abaixo da dupla de botões ativada na barra direita.

## Publicação e ativação

**IMPORTANTE:** os arquivos binários ainda não foram implantados na hospedagem pela integração GitHub; o repositório contém a implementação da aplicação, mas não os 853 MB de STL. Os pacotes de ativos foram preparados separadamente para implantação no armazenamento estático/CDN sob `/origo-assets/v1/`.

Para disponibilizar:

1. Extrair os **três pacotes de implantação** na raiz pública da hospedagem, preservando a estrutura `origo-assets/v1/`.
2. Verificar que `/origo-assets/v1/catalog.json`, os dois arquivos GLB, as duas imagens PNG e os 34 STL respondem corretamente.
3. Conferir os SHA-256 e testar o carregamento das arcadas e a seleção das 17 partes de cada produto.
4. Verificar a **procedência, os direitos de uso, a licença aberta e os campos de citação**. Não inventar informações ainda não definidas.
5. Somente após essa autorização alterar `publicationStatus` de `pending-review` para `published` no `catalog.json`, para liberar os cards e as páginas de produto.
6. Testar downloads dos arquivos individuais, ZIP selecionados e ZIP completo em navegadores desktop e móvel, incluindo limites de memória em downloads grandes.

Sem o catálogo publicado, `/origo` apresenta uma mensagem institucional de **acervo em preparação** em vez de links incompletos.

## Continuidade técnica

- Acrescentar backend/serviço de geração ZIP em streaming para grandes conjuntos, evitando sobrecarga de memória em dispositivos móveis.
- Homologar a visualização em navegador real, especialmente os 17 encaixes por arcada, oclusão e odontograma bidirecional.
- Verificar licenças, metodologia e atribuição científica antes da publicação.
- Criar registros de versão congelada para suporte à reprodutibilidade científica.
- Ampliar novas especialidades apenas quando houver produtos completos e aprovados.

A infraestrutura é modular: os produtos são uma lista de IDs de componentes; o hash identifica conteúdo físico, e a compatibilidade geométrica não é presumida apenas pela numeração dentária.
