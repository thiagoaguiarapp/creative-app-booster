import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router";
import {
  Bike,
  ChevronRight,
  CircleDollarSign,
  Crown,
  Download,
  Fuel,
  Gauge,
  HandCoins,
  Lock,
  Printer,
  Receipt,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AtalhoPaginas } from "@/components/atalho-paginas";
import { baixarArquivo } from "@/lib/baixar-arquivo";
import { PageHeader, SectionCard, StatCard } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { montaDespesasUnificadas } from "@/lib/despesas-unificadas";
import { paresDuplicados } from "@/lib/fechamento";
import { painelQueryOptions } from "@/lib/painel-query";
import { brl, type Manutencao } from "@/lib/sheets-types";
import { ehCategoriaManutencao } from "@/lib/manutencao-link";
import { cn } from "@/lib/utils";
import { conciliacaoRecebimentos } from "@/lib/conciliacao";

export const Route = createFileRoute("/relatorio")({
  head: () => ({
    meta: [
      { title: "Relatório — No Corre" },
      {
        name: "description",
        content:
          "Relatório completo por período: faturamento, combustível, despesas, manutenção e lucro líquido do entregador.",
      },
      { property: "og:title", content: "Relatório — No Corre" },
      {
        property: "og:description",
        content:
          "Faturamento, custos, km rodado e lucro líquido consolidados no período escolhido.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(painelQueryOptions());
  },
  errorComponent: ({ error }) => (
    <div role="alert" className="p-6 text-sm text-destructive">
      {(error as Error).message}
    </div>
  ),
  notFoundComponent: () => <div className="p-6">Nada encontrado.</div>,
  component: RelatorioPage,
});

const iso = (d: Date) => d.toISOString().slice(0, 10);
const hoje = () => new Date();

function inicioMes(offset = 0) {
  const d = hoje();
  return new Date(d.getFullYear(), d.getMonth() + offset, 1);
}
function fimMes(offset = 0) {
  const d = hoje();
  return new Date(d.getFullYear(), d.getMonth() + offset + 1, 0);
}

const PRESETS = [
  { label: "Mês atual", de: () => iso(inicioMes()), ate: () => iso(fimMes()) },
  { label: "Mês passado", de: () => iso(inicioMes(-1)), ate: () => iso(fimMes(-1)) },
  {
    label: "Últimos 30 dias",
    de: () => iso(new Date(Date.now() - 29 * 86400000)),
    ate: () => iso(hoje()),
  },
  {
    label: "Ano atual",
    de: () => `${hoje().getFullYear()}-01-01`,
    ate: () => iso(hoje()),
  },
  { label: "Tudo", de: () => "", ate: () => "" },
];

type TipoFiltro = "todos" | "ganho" | "abastecimento" | "despesa" | "manutencao" | "repasse";
const TIPOS_FILTRO: TipoFiltro[] = ["todos", "ganho", "abastecimento", "despesa", "manutencao", "repasse"];
const ROTULO_TIPO: Record<TipoFiltro, string> = {
  todos: "Todos",
  ganho: "Faturamento",
  abastecimento: "Combustível",
  despesa: "Despesas",
  manutencao: "Manutenção",
  repasse: "Recebimentos",
};
const ABA_DO_TIPO: Record<Exclude<TipoFiltro, "todos">, string> = {
  ganho: "geral",
  abastecimento: "abastecimento",
  despesa: "despesa",
  manutencao: "manutencao",
  repasse: "repasse",
};
const normaliza = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const MESES = [
  "jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez",
];

function rotuloMes(isoMes: string) {
  const [y, m] = isoMes.split("-");
  return `${MESES[Number(m) - 1]}/${y}`;
}

/** KM do período: diferença de odômetro quando disponível, senão soma de KM RODADO. */
function kmPeriodo(abast: { odometro: number; kmRodado: number }[]) {
  const validos = abast.filter((a) => a.odometro > 0).sort((a, b) => a.odometro - b.odometro);
  if (validos.length >= 2) {
    const diff = validos[validos.length - 1]!.odometro - validos[0]!.odometro;
    if (diff > 0) return diff;
  }
  return abast.reduce((s, a) => s + a.kmRodado, 0);
}


function RelatorioPage() {
  const { data } = useSuspenseQuery(painelQueryOptions());
  const premium = useRouteContext({ from: "__root__" }).usuario?.isPremium ?? false;
  const [de, setDe] = useState(() => iso(inicioMes()));
  const [ate, setAte] = useState(() => iso(fimMes()));
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<TipoFiltro>("todos");
  const [veiculo, setVeiculo] = useState("");
  const [aba, setAba] = useState("geral");
  const [detalhe, setDetalhe] = useState<DetalheCard>(null);

  const filtrosAtivos = [
    busca.trim() && `"${busca.trim()}"`,
    tipo !== "todos" && ROTULO_TIPO[tipo],
    veiculo,
  ].filter(Boolean) as string[];
  const filtrando = filtrosAtivos.length > 0;
  const resumoFiltros = filtrosAtivos.join(" · ");

  const veiculos = useMemo(() => {
    const set = new Set<string>();
    for (const a of data.abastecimentos) if (a.veiculo) set.add(a.veiculo);
    for (const m of data.manutencoes) if (m.veiculo) set.add(m.veiculo);
    return [...set].sort();
  }, [data]);

  const filtrarPor = (texto: string, t: TipoFiltro) => {
    if (busca === texto) {
      setBusca("");
      setTipo("todos");
      return;
    }
    setBusca(texto);
    setTipo(t);

    if (t !== "todos") setAba(ABA_DO_TIPO[t]);
  };

  const dentro = (i: string) => (!i ? false : (!de || i >= de) && (!ate || i <= ate));

  const r = useMemo(() => {
    const termo = normaliza(busca);
    const casa = (...campos: (string | undefined)[]) =>
      !termo || campos.some((c) => normaliza(c ?? "").includes(termo));
    const ok = (t: TipoFiltro) => tipo === "todos" || tipo === t;
    const periodo = (i: string) => (de || ate ? dentro(i) : true);
    const veic = (v?: string) => !veiculo || v === veiculo;
    // filtro de veículo só se aplica a quem tem veículo (combustível/manutenção)
    const semVeic = !veiculo;
    const ganhos = data.ganhos.filter((g) => semVeic && ok("ganho") && periodo(g.iso) && casa(g.plataforma));
    const abast = data.abastecimentos.filter((a) => ok("abastecimento") && periodo(a.iso) && veic(a.veiculo) && casa(a.posto, a.combustivel, a.veiculo, a.pagamento, "combustivel abastecimento"));
    const despesas = data.despesas.filter((d) => semVeic && ok("despesa") && periodo(d.iso) && casa(d.categoria, d.descricao, d.pagamento));
    const repasses = data.repasses.filter((x) => semVeic && ok("repasse") && periodo(x.iso) && casa(x.aplicativo, x.forma));
    const manut = data.manutencoes.filter((m) => ok("manutencao") && periodo(m.iso) && veic(m.veiculo) && casa(m.servico, m.veiculo));

    const faturamento = ganhos.reduce((s, g) => s + g.faturamento, 0);
    const corridas = ganhos.reduce((s, g) => s + g.corridas, 0);
    const recebido = repasses.reduce((s, x) => s + x.valor, 0);
    const combustivel = abast.reduce((s, a) => s + a.valorPago, 0);
    const litros = abast.reduce((s, a) => s + a.litros, 0);
    const km = kmPeriodo(abast);
    // manutenções que também foram lançadas como despesa seriam contadas duas
    // vezes no custo — o valor fica só na despesa, que carrega o pagamento.
    const duplicadas = new Set(
      paresDuplicados(data.despesas, data.manutencoes).map((p) => p.manutencao.row),
    );
    // despesas de oficina/peças/óleo contam no card Manutenção, não em Despesas
    const ehManut = (d: { categoria: string; descricao: string }) =>
      ehCategoriaManutencao(d.categoria) || ehCategoriaManutencao(d.descricao);
    const despesasCusto = despesas.filter((d) => !ehManut(d));
    const manutDespesas: Manutencao[] = data.despesas
      .filter((d) => semVeic && ok("manutencao") && periodo(d.iso) && ehManut(d) && casa(d.categoria, d.descricao, d.pagamento))
      .map((d) => ({
        id: d.id, row: `despesa-${d.row}`, veiculo: "", data: d.data, iso: d.iso,
        servico: d.descricao || d.categoria, kmTroca: 0, validadeKm: 0, valor: d.valor,
        observacao: d.categoria, pagamento: d.pagamento,
      }));
    const manutCusto = [...manut.filter((m) => !duplicadas.has(m.row)), ...manutDespesas];
    const outras = despesasCusto.reduce((s, d) => s + d.valor, 0);
    const manutencao = manutCusto.reduce((s, m) => s + m.valor, 0);
    const custos = combustivel + outras + manutencao;

    const lucro = faturamento - custos;

    const grupo = <T,>(itens: T[], chave: (t: T) => string, valor: (t: T) => number) => {
      const m = new Map<string, number>();
      for (const it of itens) m.set(chave(it), (m.get(chave(it)) ?? 0) + valor(it));
      return [...m.entries()]
        .map(([nome, v]) => ({ nome, valor: v }))
        .sort((a, b) => b.valor - a.valor);
    };

    const porPlataforma = grupo(ganhos, (g) => g.plataforma, (g) => g.faturamento);
    const porCategoria = grupo(despesasCusto, (d) => d.categoria, (d) => d.valor);

    const mesesSet = new Map<
      string,
      { fat: number; comb: number; desp: number; manut: number; corridas: number; litros: number }
    >();
    const bucket = (k: string) =>
      mesesSet.get(k) ??
      (mesesSet.set(k, { fat: 0, comb: 0, desp: 0, manut: 0, corridas: 0, litros: 0 }), mesesSet.get(k)!);
    for (const g of ganhos) if (g.iso) { const b = bucket(g.iso.slice(0, 7)); b.fat += g.faturamento; b.corridas += g.corridas; }
    for (const a of abast) if (a.iso) { const b = bucket(a.iso.slice(0, 7)); b.comb += a.valorPago; b.litros += a.litros; }
    for (const d of despesasCusto) if (d.iso) bucket(d.iso.slice(0, 7)).desp += d.valor;
    for (const m of manutCusto) if (m.iso) bucket(m.iso.slice(0, 7)).manut += m.valor;
    const porMes = [...mesesSet.entries()]
      .map(([mes, v]) => ({ mes, ...v, lucro: v.fat - v.comb - v.desp - v.manut }))
      .sort((a, b) => b.mes.localeCompare(a.mes));

    // série do gráfico: dia a dia quando o período cabe em ~2 meses, senão mês a mês
    const vazio = () => ({ fat: 0, comb: 0, desp: 0, manut: 0, corridas: 0, litros: 0 });
    const diario = !!de && !!ate && (new Date(ate).getTime() - new Date(de).getTime()) / 864e5 <= 62;
    let serie: { mes: string; rotulo: string; fat: number; comb: number; desp: number; manut: number; corridas: number; litros: number; lucro: number }[];
    if (diario) {
      const dias = new Map<string, ReturnType<typeof vazio>>();
      const d0 = new Date(`${de}T12:00:00`);
      const d1 = new Date(`${ate}T12:00:00`);
      for (let d = d0; d <= d1; d = new Date(d.getTime() + 864e5)) {
        dias.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, vazio());
      }
      for (const g of ganhos) { const b = dias.get(g.iso); if (b) { b.fat += g.faturamento; b.corridas += g.corridas; } }
      for (const a of abast) { const b = dias.get(a.iso); if (b) { b.comb += a.valorPago; b.litros += a.litros; } }
      for (const x of despesasCusto) { const b = dias.get(x.iso); if (b) b.desp += x.valor; }
      for (const m of manutCusto) { const b = dias.get(m.iso); if (b) b.manut += m.valor; }
      serie = [...dias.entries()].map(([k, v]) => ({ mes: k, rotulo: `${k.slice(8, 10)}/${k.slice(5, 7)}`, ...v, lucro: v.fat - v.comb - v.desp - v.manut }));
    } else {
      serie = [...porMes].reverse().map((m) => ({ ...m, rotulo: rotuloMes(m.mes) }));
    }

    return {
      faturamento, corridas, recebido, combustivel, litros, km, outras,
      manutencao, custos, lucro, porPlataforma, porCategoria, porMes, serie, diario,
      listas: { ganhos, abast, despesas: despesasCusto, repasses, manut: manutCusto },
      qtd: { ganhos: ganhos.length, abast: abast.length, despesas: despesasCusto.length, repasses: repasses.length, manut: manutCusto.length },
    };
  }, [data, de, ate, busca, tipo, veiculo]);


  const baixarCsv = async () => {
    const linhas: string[][] = [
      ["Relatório No Corre", `${de || "início"} a ${ate || "hoje"}`],
      ...(busca || tipo !== "todos" || veiculo
        ? [["Filtro", [busca && `busca "${busca}"`, tipo !== "todos" && ROTULO_TIPO[tipo], veiculo].filter(Boolean).join(" · ")]]
        : []),
      [],
      ["Indicador", "Valor"],
      ["Faturamento", r.faturamento.toFixed(2)],
      ["Recebido (recebimentos)", r.recebido.toFixed(2)],
      ["Combustível", r.combustivel.toFixed(2)],
      ["Despesas", r.outras.toFixed(2)],
      ["Manutenção", r.manutencao.toFixed(2)],
      ["Custo total", r.custos.toFixed(2)],
      ["Lucro líquido", r.lucro.toFixed(2)],
      ["Corridas", String(r.corridas)],
      ["KM rodados", String(r.km)],
      ["Litros", r.litros.toFixed(2)],
      [],
      ["Mês", "Faturamento", "Combustível", "Despesas", "Manutenção", "Lucro"],
      ...r.porMes.map((m) => [
        rotuloMes(m.mes), m.fat.toFixed(2), m.comb.toFixed(2), m.desp.toFixed(2),
        m.manut.toFixed(2), m.lucro.toFixed(2),
      ]),
    ];
    const csv = linhas.map((l) => l.join(";")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    await baixarArquivo(blob, `relatorio-${de || "inicio"}-${ate || "hoje"}.csv`);
  };

  const baixarPdf = async () => {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);
    const doc = new jsPDF();
    const fmt = (s: string) => (s ? s.split("-").reverse().join("/") : "");
    doc.setFontSize(16);
    doc.text("Relatório No Corre", 14, 18);
    doc.setFontSize(10);
    doc.text(`Período: ${fmt(de) || "início"} a ${fmt(ate) || "hoje"}`, 14, 25);
    autoTable(doc, {
      startY: 30,
      head: [["Indicador", "Valor"]],
      body: [
        ["Faturamento", brl(r.faturamento)],
        ["Recebido (recebimentos)", brl(r.recebido)],
        ["Combustível", brl(r.combustivel)],
        ["Despesas", brl(r.outras)],
        ["Manutenção", brl(r.manutencao)],
        ["Custo total", brl(r.custos)],
        ["Lucro líquido", brl(r.lucro)],
        ["Corridas", String(r.corridas)],
        ["KM rodados", String(r.km)],
        ["Litros", r.litros.toFixed(2)],
      ],
      headStyles: { fillColor: [251, 129, 6] },
    });
    if (r.porMes.length) {
      autoTable(doc, {
        head: [["Mês", "Faturamento", "Combustível", "Despesas", "Manutenção", "Lucro"]],
        body: r.porMes.map((m) => [
          rotuloMes(m.mes), brl(m.fat), brl(m.comb), brl(m.desp), brl(m.manut), brl(m.lucro),
        ]),
        headStyles: { fillColor: [251, 129, 6] },
      });
    }
    const blob = doc.output("blob");
    await baixarArquivo(blob, `relatorio-${de || "inicio"}-${ate || "hoje"}.pdf`);
  };

  const margem = r.faturamento ? (r.lucro / r.faturamento) * 100 : 0;
  const totaisMes = r.porMes.reduce(
    (t, m) => ({
      corridas: t.corridas + m.corridas,
      fat: t.fat + m.fat,
      comb: t.comb + m.comb,
      desp: t.desp + m.desp,
      manut: t.manut + m.manut,
      lucro: t.lucro + m.lucro,
    }),
    { corridas: 0, fat: 0, comb: 0, desp: 0, manut: 0, lucro: 0 },
  );

  // Lançamentos que formam o valor de cada card da aba Geral.
  // "custos" usa a lista unificada (sem duplicar manutenção lançada como
  // despesa) e respeita o mesmo filtro de veículo do total do card.
  const detalheInfo = useMemo((): { titulo: string; total: number; linhas: LinhaDetalhe[] } | null => {
    if (!detalhe) return null;
    if (detalhe === "faturamento") {
      return {
        titulo: "Faturamento",
        total: r.faturamento,
        linhas: [...r.listas.ganhos]
          .sort((a, b) => b.iso.localeCompare(a.iso))
          .map((g) => ({
            id: g.row,
            data: g.data,
            texto: g.plataforma || "Sem app",
            sub: g.corridas ? `${g.corridas} entrega(s)` : "",
            valor: g.faturamento,
          })),
      };
    }
    if (detalhe === "combustivel") {
      return {
        titulo: "Combustível",
        total: r.combustivel,
        linhas: [...r.listas.abast]
          .sort((a, b) => b.iso.localeCompare(a.iso))
          .map((a) => ({
            id: a.row,
            data: a.data,
            texto: [a.combustivel, a.posto].filter(Boolean).join(" · ") || "Abastecimento",
            sub: a.litros ? `${a.litros.toFixed(1)} L` : "",
            valor: a.valorPago,
          })),
      };
    }
    if (detalhe === "manutencao") {
      return {
        titulo: "Manutenção",
        total: r.manutencao,
        linhas: [...r.listas.manut]
          .sort((a, b) => b.iso.localeCompare(a.iso))
          .map((m) => ({
            id: m.row,
            data: m.data,
            texto: m.servico || "Manutenção",
            sub: m.veiculo || "",
            valor: m.valor,
          })),
      };
    }
    // custos: mesmo universo do card "Custo total"
    const itens = montaDespesasUnificadas(data).filter((it) => {
      if (!dentro(it.iso)) return false;
      if (veiculo) {
        if (it.tipo === "despesa") return false;
        const v = (it.bruto as { veiculo?: string }).veiculo;
        if (v !== veiculo) return false;
      }
      if (tipo === "despesa") return it.tipo === "despesa";
      if (tipo === "abastecimento") return it.tipo === "abastecimento";
      if (tipo === "manutencao") return it.tipo === "manutencao";
      if (tipo === "ganho" || tipo === "repasse") return false;
      return true;
    });
    return {
      titulo: "Custo total",
      total: r.custos,
      linhas: itens.map((it) => ({
        id: it.id,
        data: it.data,
        texto: it.categoria || it.origem,
        sub: it.descricao || it.origem,
        valor: it.valor,
      })),
    };
  }, [detalhe, r, data, de, ate, tipo, veiculo]);


  const r2 = (v: number) => Math.round(v * 100) / 100;
  const meses = r.serie;
  const quando = r.diario ? "dia a dia" : "mês a mês";
  const graficoUnico = (titulo: string, desc: string, nome: string, cor: string, valor: (m: (typeof meses)[number]) => number, litros = false) => (
    <SectionCard title={titulo} description={desc}>
      {meses.every((m) => valor(m) === 0) ? (
        <p className="text-sm text-muted-foreground">Sem dados no período.</p>
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={meses.map((m) => ({ mes: m.rotulo, [nome]: r2(valor(m)), Litros: r2(m.litros) }))}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="mes" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <Tooltip
                formatter={(v: number, n: string) => (n === "Litros" ? `${v.toFixed(1)} L` : brl(v))}
                contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey={nome} stroke={cor} strokeWidth={2} dot={r.diario ? false : { r: 3 }} />
              {litros && <Line type="monotone" dataKey="Litros" stroke="transparent" legendType="none" dot={false} activeDot={false} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </SectionCard>
  );
  const grafDespesa = graficoUnico("Evolução das despesas", `Gastos operacionais ${quando}`, "Despesas", "var(--destructive)", (m) => m.desp);
  const grafManut = graficoUnico("Evolução da manutenção", `Gastos com oficina e peças ${quando}`, "Manutenção", "var(--warning, var(--chart-3))", (m) => m.manut);
  const grafAbast = graficoUnico("Evolução do combustível", `Valor abastecido ${quando} (toque para ver os litros)`, "Combustível", "var(--primary)", (m) => m.comb, true);

  const limparAqui = busca ? (
    <button
      type="button"
      onClick={() => { setBusca(""); setTipo("todos"); }}
      className="mt-3 inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-primary"
    >
      ✕ Limpar filtro "{busca}"
    </button>
  ) : null;

  const evolucao = (
    <SectionCard title="Evolução" description={`Faturamento x custos ${quando}`}>
      {r.porMes.length < 1 ? (
        <p className="text-sm text-muted-foreground">Sem dados no período.</p>
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={r.serie.map((m) => ({
                mes: m.rotulo,
                Faturamento: Math.round(m.fat * 100) / 100,
                Custos: Math.round((m.comb + m.desp + m.manut) * 100) / 100,
              }))}
              margin={{ top: 8, right: 4, left: -16, bottom: 0 }}
              barGap={2}
              barCategoryGap="20%"
            >
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="mes" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <Tooltip
                cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                formatter={(v: number) => brl(v)}
                contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
              <Bar dataKey="Faturamento" fill="var(--success, var(--chart-2))" radius={[6, 6, 0, 0]} maxBarSize={24} />
              <Bar dataKey="Custos" fill="var(--destructive)" radius={[6, 6, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </SectionCard>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-3 sm:gap-4 lg:gap-6">
      <PageHeader
        title="Relatório"
        subtitle="Consolidado de ganhos, custos e lucro líquido"
        action={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" size="sm" asChild className="px-2 sm:px-3">
              <Link to="/contas-a-pagar">Fluxo de caixa</Link>
            </Button>
            {premium && (
              <>
                <Button variant="outline" size="sm" onClick={baixarCsv} className="px-2 sm:px-3">
                  <Download className="size-4" /> CSV
                </Button>
                <Button variant="outline" size="sm" onClick={baixarPdf} className="px-2 sm:px-3">
                  <Download className="size-4" /> PDF
                </Button>
                <Button size="sm" onClick={() => window.print()} className="px-2 sm:px-3">
                  <Printer className="size-4" /> <span className="hidden sm:inline">Imprimir</span>
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="flex flex-col items-center gap-3 print:hidden">
        <AtalhoPaginas />
      </div>

      <SectionCard title="Período" description="Escolha um atalho ou defina as datas">
        <div className="flex flex-col gap-3 sm:gap-4">
          <div className="flex flex-wrap gap-2 print:hidden">
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                size="sm"
                className="h-8 text-xs"
                variant={de === p.de() && ate === p.ate() ? "default" : "secondary"}
                onClick={() => {
                  setDe(p.de());
                  setAte(p.ate());
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3 sm:gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="de" className="text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs">
                De
              </Label>
              <Input id="de" type="date" value={de} onChange={(e) => setDe(e.target.value)} className="h-9 w-36 text-xs sm:w-44 sm:text-sm" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="ate" className="text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs">
                Até
              </Label>
              <Input id="ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="h-9 w-36 text-xs sm:w-44 sm:text-sm" />
            </div>
            <p className="text-[10px] text-muted-foreground sm:text-xs">
              {r.qtd.ganhos} ganhos · {r.qtd.abast} abastecimentos · {r.qtd.despesas} despesas ·{" "}
              {r.qtd.repasses} recebimentos · {r.qtd.manut} manutenções
            </p>
          </div>
        </div>
      </SectionCard>


      {filtrando && (
        <div className="panel flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
          <span className="min-w-0">
            Filtrando: {resumoFiltros}
            {" — "}resultado {brl(r.lucro)} líquido
          </span>
          <button
            type="button"
            className="shrink-0 font-medium text-primary"
            onClick={() => {
              setBusca("");
              setTipo("todos");
              setVeiculo("");
            }}
          >
            Limpar filtros
          </button>
        </div>
      )}

      <Tabs value={aba} onValueChange={setAba}>
        <div className="-mx-3 overflow-x-auto px-3 print:hidden sm:mx-0 sm:px-0">
          <TabsList className="w-max">
            <TabsTrigger value="geral" className="text-xs">Geral</TabsTrigger>
            <TabsTrigger value="despesa" className="text-xs">Despesa{!premium && <Crown className="ml-1 size-3 text-primary" />}</TabsTrigger>
            <TabsTrigger value="manutencao" className="text-xs">Manutenção{!premium && <Crown className="ml-1 size-3 text-primary" />}</TabsTrigger>
            <TabsTrigger value="abastecimento" className="text-xs">Abastecimento{!premium && <Crown className="ml-1 size-3 text-primary" />}</TabsTrigger>
            <TabsTrigger value="recebimentos" className="text-xs">Recebimentos{!premium && <Crown className="ml-1 size-3 text-primary" />}</TabsTrigger>
          </TabsList>
        </div>

        {!premium && aba !== "geral" && (
          <div className="mt-3 flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
            <Crown className="size-8 text-primary" />
            <p className="font-semibold">Recurso Premium</p>
            <p className="text-sm text-muted-foreground">
              Veja o detalhamento de despesas, manutenção, abastecimento e recebimentos, com gráficos, médias e listas completas.
            </p>
            <Button asChild><Link to="/premium">Desbloquear Premium</Link></Button>
          </div>
        )}

        <TabsContent value="geral" className="mt-3 flex flex-col gap-3 sm:gap-4 lg:gap-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
            <CardClicavel onAbrir={() => setDetalhe("faturamento")}>
              <StatCard label="Faturamento" value={brl(r.faturamento)} hint={`${r.qtd.ganhos} ganhos`} icon={CircleDollarSign} tone="success" />
            </CardClicavel>
            <CardClicavel onAbrir={() => setDetalhe("custos")}>
              <StatCard label="Custo total" value={brl(r.custos)} hint="Tudo que saiu" icon={Receipt} tone="destructive" />
            </CardClicavel>
            <div className="col-span-2 sm:col-span-1">
              <StatCard label="Lucro líquido" value={brl(r.lucro)} hint={`Margem de ${margem.toFixed(1)}%`} icon={TrendingUp} tone={r.lucro >= 0 ? "success" : "destructive"} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Corridas" value={String(r.corridas)} hint={`Ticket médio ${brl(r.corridas ? r.faturamento / r.corridas : 0)}`} icon={Bike} />
            <StatCard label="KM rodados" value={`${r.km.toLocaleString("pt-BR")} km`} hint={`${r.litros.toFixed(1)} L abastecidos`} icon={Gauge} />
            <CardClicavel onAbrir={() => setDetalhe("combustivel")}>
              <StatCard label="Combustível" value={brl(r.combustivel)} hint={`${r.km ? brl(r.combustivel / r.km) : brl(0)} por km`} icon={Fuel} tone="warning" />
            </CardClicavel>
            <CardClicavel onAbrir={() => setDetalhe("manutencao")}>
              <StatCard label="Manutenção" value={brl(r.manutencao)} hint={`${r.qtd.manut} serviços`} icon={Wrench} />
            </CardClicavel>
          </div>

          <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
            <SectionCard title="Faturamento por plataforma">
              <Barras itens={r.porPlataforma} total={r.faturamento} onEscolher={(n) => filtrarPor(n, "todos")} ativo={busca} />
              {limparAqui}
            </SectionCard>
            <SectionCard title="Despesas por categoria">
              <Barras itens={r.porCategoria} total={r.outras} onEscolher={(n) => filtrarPor(n, "despesa")} ativo={busca} />
              {limparAqui}
            </SectionCard>
          </div>

          <SectionCard title="Resumo mensal" description="Todo o período dividido por mês">
            <div className="-mx-3 max-w-[calc(100%+1.5rem)] overflow-x-auto sm:-mx-5 sm:max-w-[calc(100%+2.5rem)]">
              <Table className="min-w-[600px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap text-[10px] sm:text-xs">Mês</TableHead>
                    <TableHead className="whitespace-nowrap text-right text-[10px] sm:text-xs">Corridas</TableHead>
                    <TableHead className="whitespace-nowrap text-right text-[10px] sm:text-xs">Faturamento</TableHead>
                    <TableHead className="whitespace-nowrap text-right text-[10px] sm:text-xs">Combustível</TableHead>
                    <TableHead className="whitespace-nowrap text-right text-[10px] sm:text-xs">Despesas</TableHead>
                    <TableHead className="whitespace-nowrap text-right text-[10px] sm:text-xs">Manutenção</TableHead>
                    <TableHead className="whitespace-nowrap text-right text-[10px] sm:text-xs">Lucro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.porMes.map((m) => (
                    <TableRow key={m.mes}>
                      <TableCell className="whitespace-nowrap text-[10px] font-medium sm:text-xs">{rotuloMes(m.mes)}</TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] sm:text-xs">{m.corridas || "—"}</TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] text-success sm:text-xs">{brl(m.fat)}</TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] sm:text-xs">{brl(m.comb)}</TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] sm:text-xs">{brl(m.desp)}</TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] sm:text-xs">{brl(m.manut)}</TableCell>
                      <TableCell className={`num whitespace-nowrap text-right text-[10px] font-semibold sm:text-xs ${m.lucro >= 0 ? "text-success" : "text-destructive"}`}>
                        {brl(m.lucro)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {r.porMes.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-[10px] text-muted-foreground sm:text-sm">
                        Nenhum lançamento nesse período.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
                {r.porMes.length > 0 && (
                  <TableFooter>
                    <TableRow>
                      <TableCell className="whitespace-nowrap text-[10px] font-semibold sm:text-xs">Total</TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] font-semibold sm:text-xs">
                        {totaisMes.corridas || "—"}
                      </TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] font-semibold text-success sm:text-xs">
                        {brl(totaisMes.fat)}
                      </TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] font-semibold sm:text-xs">
                        {brl(totaisMes.comb)}
                      </TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] font-semibold sm:text-xs">
                        {brl(totaisMes.desp)}
                      </TableCell>
                      <TableCell className="num whitespace-nowrap text-right text-[10px] font-semibold sm:text-xs">
                        {brl(totaisMes.manut)}
                      </TableCell>
                      <TableCell className={`num whitespace-nowrap text-right text-[10px] font-bold sm:text-xs ${totaisMes.lucro >= 0 ? "text-success" : "text-destructive"}`}>
                        {brl(totaisMes.lucro)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </div>
          </SectionCard>

          {evolucao}
        </TabsContent>

        <TabsContent value="despesa" className={cn("mt-3 flex flex-col gap-3 sm:gap-4", !premium && "hidden")}>
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Total de despesas" value={brl(r.outras)} icon={Receipt} tone="destructive" />
            <StatCard label="Lançamentos" value={String(r.listas.despesas.length)} icon={Receipt} />
            <StatCard
              label="Média por lançamento"
              value={brl(r.listas.despesas.length ? r.outras / r.listas.despesas.length : 0)}
              icon={CircleDollarSign}
            />
            <StatCard
              label="% do faturamento"
              value={`${r.faturamento ? ((r.outras / r.faturamento) * 100).toFixed(1) : "0,0"}%`}
              icon={TrendingUp}
            />
          </div>
          {grafDespesa}
          <SectionCard title="Despesas por categoria">
            <Barras itens={r.porCategoria} total={r.outras} onEscolher={(n) => filtrarPor(n, "despesa")} ativo={busca} />
              {limparAqui}
          </SectionCard>
          <TabelaLista
            titulo="Despesas do período"
            colunas={["Data", "Categoria", "Descrição", "Pagamento", "Valor"]}
            linhas={[...r.listas.despesas]
              .sort((a, b) => b.iso.localeCompare(a.iso))
              .map((d) => ({
                id: d.id,
                celulas: [d.data, d.categoria || "—", d.descricao || "—", d.pagamento || "—"],
                valor: d.valor,
              }))}
            total={r.outras}
          />
        </TabsContent>

        <TabsContent value="manutencao" className={cn("mt-3 flex flex-col gap-3 sm:gap-4", !premium && "hidden")}>
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Total em manutenção" value={brl(r.manutencao)} icon={Wrench} tone="warning" />
            <StatCard label="Serviços" value={String(r.listas.manut.length)} icon={Wrench} />
            <StatCard
              label="Média por serviço"
              value={brl(r.listas.manut.length ? r.manutencao / r.listas.manut.length : 0)}
              icon={CircleDollarSign}
            />
            <StatCard
              label="Custo por km"
              value={r.km ? brl(r.manutencao / r.km) : brl(0)}
              icon={Gauge}
            />
          </div>
          {grafManut}
          <TabelaLista
            titulo="Manutenções do período"
            colunas={["Data", "Veículo", "Serviço", "Km da troca", "Valor"]}
            linhas={[...r.listas.manut]
              .sort((a, b) => b.iso.localeCompare(a.iso))
              .map((m) => ({
                id: m.id,
                celulas: [
                  m.data,
                  m.veiculo || "—",
                  m.servico || "—",
                  m.kmTroca ? `${m.kmTroca.toLocaleString("pt-BR")} km` : "—",
                ],
                valor: m.valor,
              }))}
            total={r.manutencao}
          />
        </TabsContent>


        <TabsContent value="abastecimento" className={cn("mt-3 flex flex-col gap-3 sm:gap-4", !premium && "hidden")}>
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Combustível" value={brl(r.combustivel)} icon={Fuel} tone="warning" />
            <StatCard label="Litros" value={`${r.litros.toFixed(1)} L`} icon={Fuel} />
            <StatCard
              label="Preço médio do litro"
              value={brl(r.litros ? r.combustivel / r.litros : 0)}
              icon={CircleDollarSign}
            />
            <StatCard
              label="Consumo médio"
              value={`${r.litros ? (r.km / r.litros).toFixed(1) : "0,0"} km/L`}
              hint={`${r.km.toLocaleString("pt-BR")} km rodados`}
              icon={Gauge}
            />
          </div>
          {grafAbast}
          <TabelaLista
            titulo="Abastecimentos do período"
            colunas={["Data", "Posto", "Combustível", "Litros", "Valor"]}
            linhas={[...r.listas.abast]
              .sort((a, b) => b.iso.localeCompare(a.iso))
              .map((a) => ({
                id: a.id,
                celulas: [
                  a.data,
                  a.posto || "—",
                  a.combustivel || "—",
                  a.litros ? `${a.litros.toFixed(2)} L` : "—",
                ],
                valor: a.valorPago,
              }))}
            total={r.combustivel}
          />
        </TabsContent>

        <TabsContent value="recebimentos" className={cn("mt-3 flex flex-col gap-3 sm:gap-4", !premium && "hidden")}>
          {(() => {
            const reps = r.listas.repasses;
            const taxas = reps.reduce((s, x) => s + (x.taxa || 0), 0);
            const agrupa = (chave: (x: (typeof reps)[number]) => string) => {
              const m = new Map<string, { qtd: number; valor: number; taxa: number }>();
              for (const x of reps) {
                const k = chave(x) || "Não informado";
                const g = m.get(k) ?? { qtd: 0, valor: 0, taxa: 0 };
                g.qtd += 1; g.valor += x.valor; g.taxa += x.taxa || 0;
                m.set(k, g);
              }
              return [...m.entries()].sort((a, b) => b[1].valor - a[1].valor);
            };
            const porApp = agrupa((x) => x.aplicativo);
            const porForma = agrupa((x) => x.forma);
            const pendentes = conciliacaoRecebimentos(
              data.ganhos,
              data.repasses,
              (i) => (de || ate ? dentro(i) : true),
              de || null,
            ).filter((a) => a.pendente > 0.009);
            const aReceber = pendentes.reduce((s, a) => s + a.pendente, 0);
            return (
              <>
                <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
                  <StatCard label="Total recebido" value={brl(r.recebido)} icon={HandCoins} tone="success" />
                  <StatCard label="Taxas descontadas" value={brl(taxas)} icon={Receipt} tone="warning" />
                  <StatCard label="Faturado no período" value={brl(r.faturamento)} icon={TrendingUp} />
                  <StatCard label="Ainda a receber" value={brl(aReceber)} hint={pendentes.length ? `${pendentes.length} aplicativo(s) em aberto` : "Tudo recebido"} icon={CircleDollarSign} />
                </div>
                {pendentes.length > 0 && (
                  <TabelaLista
                    titulo="Ainda a receber por aplicativo"
                    colunas={["Aplicativo", "Do período", "De antes"]}
                    linhas={pendentes.map((a) => ({ id: `pend-${a.app}`, celulas: [a.app, brl(a.pendenteMes), brl(a.restanteAnterior)], valor: a.pendente }))}
                    total={aReceber}
                  />
                )}
                <TabelaLista
                  titulo="De quem recebi"
                  colunas={["Aplicativo / origem", "Qtd.", "Taxas"]}
                  linhas={porApp.map(([nome, g]) => ({ id: `app-${nome}`, celulas: [nome, String(g.qtd), brl(g.taxa)], valor: g.valor }))}
                  total={r.recebido}
                />
                <TabelaLista
                  titulo="Como recebi"
                  colunas={["Forma de recebimento", "Qtd.", "Taxas"]}
                  linhas={porForma.map(([nome, g]) => ({ id: `forma-${nome}`, celulas: [nome, String(g.qtd), brl(g.taxa)], valor: g.valor }))}
                  total={r.recebido}
                />
                <TabelaLista
                  titulo="Recebimentos do período"
                  colunas={["Data", "De quem", "Como", "Taxa"]}
                  linhas={[...reps]
                    .sort((a, b) => b.iso.localeCompare(a.iso))
                    .map((x) => ({
                      id: x.id,
                      celulas: [x.data, x.aplicativo || "—", x.forma || "—", x.taxa ? brl(x.taxa) : "—"],
                      valor: x.valor,
                    }))}
                  total={r.recebido}
                />
              </>
            );
          })()}
        </TabsContent>
      </Tabs>

      <Sheet open={detalhe !== null} onOpenChange={(aberto) => !aberto && setDetalhe(null)}>
        <SheetContent
          side="bottom"
          className="mx-auto flex max-h-[85dvh] w-full max-w-2xl flex-col gap-0 rounded-t-2xl p-0"
        >
          {detalheInfo && (
            <DetalheSheet info={detalheInfo} premium={premium} periodo={`${de || "início"} a ${ate || "hoje"}`} />
          )}
        </SheetContent>
      </Sheet>

    </div>
  );
}

type DetalheCard = "faturamento" | "custos" | "combustivel" | "manutencao" | null;

type LinhaDetalhe = {
  id: string;
  data: string;
  texto: string;
  sub: string;
  valor: number;
};

/** Card de resumo que abre a gaveta com a origem do valor. */
function CardClicavel({ children, onAbrir }: { children: ReactNode; onAbrir: () => void }) {
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-label="Ver de onde vem este valor"
      className="group relative h-full min-w-0 text-left transition-transform active:scale-[0.98]"
    >
      {children}
      <span className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground/70 group-hover:text-primary sm:text-[10px]">
        Detalhes <ChevronRight className="size-3" />
      </span>
    </button>
  );
}

/** Gaveta com os lançamentos que formam o valor do card. Lista completa é Premium. */
function DetalheSheet({
  info,
  premium,
  periodo,
}: {
  info: { titulo: string; total: number; linhas: LinhaDetalhe[] };
  premium: boolean;
  periodo: string;
}) {
  const visiveis = premium ? info.linhas : info.linhas.slice(0, 3);
  const escondidos = info.linhas.length - visiveis.length;

  return (
    <>
      <SheetHeader className="border-b border-border px-4 py-3 pr-12 text-left sm:px-6">
        <SheetTitle className="font-display text-base uppercase tracking-wide sm:text-lg">
          {info.titulo}
        </SheetTitle>
        <SheetDescription className="text-xs">
          {periodo} · {info.linhas.length} lançamento(s) · total {brl(info.total)}
        </SheetDescription>
      </SheetHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6">
        {info.linhas.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhum lançamento neste período.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {visiveis.map((l, i) => (
              <li
                key={l.id}
                className={cn(
                  "flex items-baseline justify-between gap-3 py-2.5",
                  !premium && i === visiveis.length - 1 && escondidos > 0 && "blur-[3px]",
                )}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{l.texto}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {l.data}
                    {l.sub ? ` · ${l.sub}` : ""}
                  </p>
                </div>
                <p className="num shrink-0 text-sm font-semibold">{brl(l.valor)}</p>
              </li>
            ))}
          </ul>
        )}

        {!premium && escondidos > 0 && (
          <div className="mt-2 flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-4 text-center">
            <Lock className="size-5 text-primary" />
            <p className="text-sm font-semibold">
              Mais {escondidos} lançamento(s) escondido(s)
            </p>
            <p className="text-xs text-muted-foreground">
              No Premium você vê a lista completa de onde vem cada valor do relatório.
            </p>
            <Button asChild size="sm" className="mt-1">
              <Link to="/premium">Desbloquear Premium</Link>
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

function Barras({
  itens,
  total,
  onEscolher,
  ativo,
}: {
  itens: { nome: string; valor: number }[];
  total: number;
  onEscolher?: (nome: string) => void;
  ativo?: string;
}) {
  if (itens.length === 0) {
    return <p className="text-xs text-muted-foreground sm:text-sm">Sem dados no período.</p>;
  }
  return (
    <div className="flex flex-col gap-2 sm:gap-3">
      {itens.slice(0, 8).map((i) => (
        <button
          type="button"
          key={i.nome}
          onClick={() => onEscolher?.(i.nome)}
          title="Toque para filtrar"
          className={`flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-muted/50 sm:gap-3 ${ativo === i.nome ? "bg-primary/10" : ""}`}
        >
          <span className="w-20 shrink-0 truncate text-[10px] text-muted-foreground sm:w-28 sm:text-sm">{i.nome}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${total ? (i.valor / total) * 100 : 0}%` }}
            />
          </div>
          <span className="num w-18 text-right text-[10px] font-medium sm:w-24 sm:text-sm">{brl(i.valor)}</span>
        </button>
      ))}
    </div>
  );
}

function TabelaLista({
  titulo,
  colunas,
  linhas,
  total,
}: {
  titulo: string;
  colunas: string[];
  linhas: { id: string; celulas: string[]; valor: number }[];
  total: number;
}) {
  return (
    <SectionCard title={titulo} description={`${linhas.length} lançamento(s) · ${brl(total)}`}>
      <div className="-mx-3 max-w-[calc(100%+1.5rem)] overflow-x-auto sm:-mx-5 sm:max-w-[calc(100%+2.5rem)]">
        <Table className="min-w-[560px]">
          <TableHeader>
            <TableRow>
              {colunas.map((c, i) => (
                <TableHead
                  key={c}
                  className={`whitespace-nowrap text-[10px] sm:text-xs ${i === colunas.length - 1 ? "text-right" : ""}`}
                >
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => (
              <TableRow key={l.id}>
                {l.celulas.map((c, i) => (
                  <TableCell
                    key={i}
                    className={`whitespace-nowrap text-[10px] sm:text-xs ${i === 0 ? "font-medium" : "text-muted-foreground"}`}
                  >
                    {c}
                  </TableCell>
                ))}
                <TableCell className="num whitespace-nowrap text-right text-[10px] font-semibold sm:text-xs">
                  {brl(l.valor)}
                </TableCell>
              </TableRow>
            ))}
            {linhas.length === 0 && (
              <TableRow>
                <TableCell colSpan={colunas.length} className="text-center text-[10px] text-muted-foreground sm:text-sm">
                  Nenhum lançamento nesse período.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </SectionCard>
  );
}
