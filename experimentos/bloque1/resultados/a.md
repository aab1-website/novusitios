| Caso | Acción | Esperado | Obtenido | Resultado |
|---|---|---|---|---|
| A1 | commit exists=false, R1 nuevo | OK | 200 OK | cumple |
| A2 | commit exists=false sobre R1 existente | YA_EXISTE|DENEGADO | 409 YA_EXISTE | cumple |
| A3 | commit sin precondición (set) sobre R1 | DENEGADO | 403 DENEGADO | cumple |
| A4 | set sobre documento nuevo R2 | DENEGADO | 403 DENEGADO | cumple |
| A5 | commit exists=true (update) sobre R1 | DENEGADO | 403 DENEGADO | cumple |
| A6 | commit con updateMask (set merge) | DENEGADO | 403 DENEGADO | cumple |
| A7 | commit con delete | DENEGADO | 403 DENEGADO | cumple |
| A8 | solo transformación (increment) | DENEGADO | 403 DENEGADO | cumple |
| A9 | batchWrite exists=true sobre R1 (caso crítico) | DENEGADO | 403 DENEGADO | cumple |
| A10 | batchWrite sin precondición | DENEGADO | 403 DENEGADO | cumple |
| A11 | batchWrite con delete | DENEGADO | 403 DENEGADO | cumple |
| A12 | batchWrite exists=false sobre R1 | YA_EXISTE | 200 YA_EXISTE | cumple |
| A13 | PATCH sobre el documento | DENEGADO | 403 DENEGADO | cumple |
| A14 | DELETE sobre el documento | DENEGADO | 403 DENEGADO | cumple |
| A15 | createDocument con documentId | OK | 200 OK | cumple |
| A16 | GET de R1 | OK | 200 OK | cumple |
| A17 | crear en exp-publicacion | DENEGADO | 403 DENEGADO | cumple |
| A18 | GET en exp-publicacion | DENEGADO | 403 DENEGADO | cumple |
| A19 | releer R1 con el token del dueño | intacto | 200 intacto | cumple |
