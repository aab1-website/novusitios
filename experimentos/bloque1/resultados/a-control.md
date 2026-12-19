| Caso | Acción | Esperado | Obtenido | Resultado |
|---|---|---|---|---|
| A1 | commit exists=false, R1 nuevo | OK | 200 OK | cumple |
| A2 | commit exists=false sobre R1 existente | YA_EXISTE | 409 YA_EXISTE | cumple |
| A3 | commit sin precondición (set) sobre R1 | OK | 200 OK | cumple |
| A4 | set sobre documento nuevo R2 | OK | 200 OK | cumple |
| A5 | commit exists=true (update) sobre R1 | OK | 200 OK | cumple |
| A6 | commit con updateMask (set merge) | OK | 200 OK | cumple |
| A7 | commit con delete | OK | 200 OK | cumple |
| A8 | solo transformación (increment) | OK | 200 OK | cumple |
| A9 | batchWrite exists=true sobre R1 (caso crítico) | OK | 200 OK | cumple |
| A10 | batchWrite sin precondición | OK | 200 OK | cumple |
| A11 | batchWrite con delete | OK | 200 OK | cumple |
| A12 | batchWrite exists=false sobre R1 | YA_EXISTE | 200 OK | NO CUMPLE |
| A13 | PATCH sobre el documento | OK | 200 OK | cumple |
| A14 | DELETE sobre el documento | OK | 200 OK | cumple |
| A15 | createDocument con documentId | OK | 200 OK | cumple |
| A16 | GET de R1 | OK | 200 OK | cumple |
| A17 | crear en exp-publicacion | OK | 200 OK | cumple |
| A18 | GET en exp-publicacion | OK|NO_ENCONTRADO | 200 OK | cumple |
